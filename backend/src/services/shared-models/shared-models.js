// SPDX-FileCopyrightText: 2024 Ondsel <development@ondsel.com>
//
// SPDX-License-Identifier: AGPL-3.0-or-later

// For more information about this file see https://dove.feathersjs.com/guides/cli/service.html
import { authenticate } from '@feathersjs/authentication'
import { discard, iff, isProvider, preventChanges, softDelete} from 'feathers-hooks-common'
import { BadRequest } from '@feathersjs/errors';
import swagger from 'feathers-swagger';

import { hooks as schemaHooks } from '@feathersjs/schema'
import _ from 'lodash';
import { canUserCreateShareLink } from '../hooks/permissions.js';
import {
  sharedModelsDataValidator,
  sharedModelsPatchValidator,
  sharedModelsQueryValidator,
  sharedModelsResolver,
  sharedModelsExternalResolver,
  sharedModelsDataResolver,
  sharedModelsPatchResolver,
  sharedModelsQueryResolver,
  sharedModelsSchema,
  sharedModelsDataSchema,
  sharedModelsPatchSchema,
  sharedModelsQuerySchema,
} from './shared-models.schema.js'
import { SharedModelsService, getOptions } from './shared-models.class.js'
import { sharedModelsPath, sharedModelsMethods } from './shared-models.shared.js'
import {getConstraint} from "../users/users.subdocs.schema.js";
import {afterCreateHandleSharedModelCuration, buildNewCurationForSharedModel} from "./shared-models.curation.js";
import {beforePatchHandleGenericCuration, removeCurationFromSearch} from "../../curation.schema.js";
import {buildNewCurationForOrganization} from "../organizations/organizations.curation.js";
import {
  copySharedModelBeforePatch,
  distributeSharedModelChanges,
  distributeSharedModelCreation, distributeSharedModelDeletion
} from "./shared-models.distrib.js";
import { commitMessage } from './message.hooks.js';
import {
  canUserAccessSharedModelGetMethod,
  handleAdditionalDataQuery,
  handleDirectSharedToUsers,
  limitSharedModelsFindToAccessible,
  validateSharedModelCreatePayload
} from './helpers.js';
import {app} from "../../app.js";
import {VersionFollowTypeMap} from "./shared-models.subdocs.schema.js";
import {applyThumbnailToFile} from "../file/file.distrib.js";

export * from './shared-models.class.js'
export * from './shared-models.schema.js'

// A configure function that registers the service and its hooks via `app.configure`
export const sharedModels = (app) => {
  // Register our service on the Feathers application
  app.use(sharedModelsPath, new SharedModelsService(getOptions(app)), {
    // A list of all methods this service exposes externally
    methods: sharedModelsMethods,
    // You can add additional custom events to be sent to clients here
    events: [],
    docs: swagger.createSwaggerServiceOptions({
      schemas: { sharedModelsSchema, sharedModelsDataSchema, sharedModelsPatchSchema ,sharedModelsQuerySchema },
      docs: {
        description: 'A model service',
        idType: 'string',
        securities: ['all'],
        operations: {
          get: {
            "parameters": [
              {
                "description": "ID of SharedModels to return",
                "in": "path",
                "name": "_id",
                "schema": {
                  "type": "string"
                },
                "required": true,
              },
              {
                "description": "Pass PIN only if shared-model protection is \"Pin\" type",
                "in": "query",
                "name": "pin",
                "schema": {
                  "type": "string"
                },
                "required": false,
              },
            ],
          }
        }
      }
    })
  })

  app.service(sharedModelsPath).publish('created', (data, context) => {
    if (data.isSystemGenerated) {
      return app.channel('authenticated').send(data);
    }
  })

  app.service(sharedModelsPath).publish('removed', (data, context) => {
    if (data.isSystemGenerated) {
      return app.channel('authenticated').send(data);
    }
  })

  app.service(sharedModelsPath).publish('patched', (data, context) => {
    if (data.isSystemGenerated) {
      return app.channel('authenticated').send(_.omit(data, 'model'));
    }
    if (data.messagesParticipants) {
      return data.messagesParticipants.map(user => app.channel(user._id.toString()).send(_.omit(data, 'model')));
    }
  })

  // Initialize hooks
  app.service(sharedModelsPath).hooks({
    around: {
      all: [
        schemaHooks.resolveExternal(sharedModelsExternalResolver),
        handleAdditionalDataQuery(),
        schemaHooks.resolveResult(sharedModelsResolver)
      ],
      create: [
        authenticate('jwt'),
      ],
      patch: [
        authenticate('jwt'),
      ],
      remove: [
        authenticate('jwt'),
      ]
    },
    before: {
      all: [
        softDelete({
          deletedQuery: async context => {
            // Allow only owner to delete shared-model
            if ( context.method === 'remove' && context.params.user ) {
              return { userId: context.params.user._id, deleted: { $ne: true } }
            }
            return { deleted: { $ne: true } };
          }
        }),
        iff(
          context => context.method === 'find' && context.params.query && context.params.query.hasOwnProperty('$paginate'),
          (context) => {
            context.params.paginate = context.params.query.$paginate === 'false' || context.params.query.$paginate === false;
            delete context.params.query.$paginate;
          }
        ),
        schemaHooks.validateQuery(sharedModelsQueryValidator),
        schemaHooks.resolveQuery(sharedModelsQueryResolver)
      ],
      find: [
        iff(
          context => context.params.authentication,
          authenticate('jwt'),
        ),
        iff(
          isProvider('external'),
          limitSharedModelsFindToAccessible,
        )
      ],
      get: [
        iff(
          context => context.params.authentication,
          authenticate('jwt'),
        ),
        iff(
          isProvider('external'),
          canUserAccessSharedModelGetMethod,
        )
      ],
      create: [
        canUserCreateShareLink,
        validateSharedModelCreatePayload,
        handleDirectSharedToUsers,
        iff(
          context => context.data.cloneModelId && !context.data.dummyModelId,
          createClone,
        ),
        schemaHooks.validateData(sharedModelsDataValidator),
        schemaHooks.resolveData(sharedModelsDataResolver)
      ],
      patch: [
        copySharedModelBeforePatch,
        iff(
          async context => {
            const sharedModel = await context.service.get(context.id);
            return context.params.user && !context.params.user._id.equals(sharedModel.userId);
          },
          preventChanges(
            false,
            'userId',
            'cloneModelId',
            'canViewModel',
            'canViewModelAttributes',
            'canUpdateModel',
            'canExportFCStd',
            'canExportSTEP',
            'canExportSTL',
            'canExportOBJ',
            'dummyModelId',
            'isActive',
            'description',
            'canDownloadDefaultModel',
            'isSystemGenerated',
            'isThumbnailGenerated',
            'pin',
          )
        ),
        preventChanges(false, 'thumbnailUrl', 'messages', 'messagesParticipants', 'protection'),
        handleDirectSharedToUsers,
        iff(
          isProvider('external'),
          iff(
            context => (
              context.beforePatchCopy.isSystemGenerated && // a voluntary link can be deactivated
              !getConstraint(context.params.user).canDisableAutomaticGenerationOfPublicLink
            ),
            preventChanges(true, 'isActive')
          ),
        ),
        iff(
          context => context.data.shouldCreateInstance,
          createUserInstance,
        ),
        iff(
          context => context.data.model,
          patchModel,
        ),
        iff(
          context => context.data.message,
          commitMessage,
        ),
        beforePatchHandleGenericCuration(buildNewCurationForSharedModel),
        schemaHooks.validateData(sharedModelsPatchValidator),
        schemaHooks.resolveData(sharedModelsPatchResolver)
      ],
      remove: []
    },
    after: {
      all: [],
      create: [
        iff(
          context => context.data.cloneModelId,
          createClone,
        ),
        distributeSharedModelCreation,
        afterCreateHandleSharedModelCuration,
      ],
      patch: [
        distributeSharedModelChanges
      ],
      remove: [
        distributeSharedModelDeletion,
        removeCurationFromSearch,
      ]
    },
    error: {
      all: []
    }
  })
}

const createClone = async (context) => {
  if (context.data.versionFollowing === VersionFollowTypeMap.active) {
    // if the versionFollowing always follows the active version, then simply point to the original model and
    // do not create a unique `isSharedModel` Model
    // context.data.dummyModelId = context.data.cloneModelId;
    return context;
  }

  const { data } = context;
  const modelService = context.app.service('models');
  const uploadService = context.app.service('upload');

  if (context.result) {
    await modelService.patch(context.result.dummyModelId, { sharedModelId: context.result._id.toString() });
    return context
  }

  if ( data.cloneModelId ) {
    const model = await modelService.get(data.cloneModelId);

    let isObjGenerated = false;
    let shouldStartObjGeneration = true;

    if (model.isObjGenerated) {
      isObjGenerated = true;
      shouldStartObjGeneration = false;
    }
    const isThumbnailGenerated = model.isThumbnailGenerated || false;

    const newModel = await modelService.create({
      'uniqueFileName': model.uniqueFileName,
      'custFileName': model.custFileName || model.file.custFileName,
      'shouldStartObjGeneration': shouldStartObjGeneration,
      'isObjGenerationInProgress': false,
      'isObjGenerated': isObjGenerated,
      'errorMsg': model.errorMsg,
      'attributes': model.attributes,
      'isSharedModel': true,
      'isSharedModelAnonymousType': true,
      'isThumbnailGenerated': isThumbnailGenerated,
      ...(model.generatedFileExtensionForViewer && {generatedFileExtensionForViewer: model.generatedFileExtensionForViewer}),
    }, {
      authentication: context.params.authentication,
    });

    if (isObjGenerated) {
      let extension = 'OBJ';
      if (model.generatedFileExtensionForViewer) {
        extension = model.generatedFileExtensionForViewer;
      } else {
        const isFcstdExists = await uploadService.checkFileExists(
          context.app.get('awsClientModelBucket'),
          `${model._id.toString()}_generated.FCSTD`
        )
        if (isFcstdExists) {
          extension = 'FCSTD';
        } else {
          const isBrepExists = await uploadService.checkFileExists(
            context.app.get('awsClientModelBucket'),
            `${model._id.toString()}_generated.BREP`
          )
          if (isBrepExists) {
            extension = 'BREP';
          }
        }
      }
      await uploadService.copy(
        `${model._id.toString()}_generated.${extension}`,
        `${newModel._id.toString()}_generated.${extension}`,
      );
    }
    if (isThumbnailGenerated) {
      await uploadService.copy(
        `public/${model._id.toString()}_thumbnail.PNG`,
        `public/${newModel._id.toString()}_thumbnail.PNG`,
      );
      context.data['isThumbnailGenerated'] = true;
    }
    context.data['dummyModelId'] = newModel._id.toString();
    return context;
  }
};


const patchModel = async (context) => {
  const { data, app } = context;
  const sharedModel = await context.service.get(context.id, { authentication: context.params.authentication });
  const modelService = app.service('models');

  const lookUpKeys = ['isObjGenerated', 'isThumbnailGenerated', 'attributes', '_id', 'generatedFileExtensionForViewer'];
  if (
    (
      sharedModel.dummyModelId.equals(data.model._id) ||
      sharedModel.dummyModelId.equals(sharedModel.model._id)
    ) &&
    _.isEmpty(_.omit(data.model, lookUpKeys))
  ) {
    await modelService.patch(
      data.model._id || sharedModel.model._id.toString(),
      _.omit(data.model, '_id'),
    );
    context.data = _.omit(data, 'model');
    return context;
  }

  if (sharedModel.dummyModelId.equals(sharedModel.model._id)) {
    throw new BadRequest('Before patching to model, first create a instance');
  }

  if (data.model.attributes && !sharedModel.canUpdateModel) {
    throw new BadRequest('Field `canUpdateModel` must be true');
  }

  if (data.model.shouldStartObjGeneration && data.model.attributes) {
    await modelService.patch(
      sharedModel.model._id.toString(),
      data.model,
      {
        ...context.params,
        accessToken: context.params.authentication?.accessToken || null,
        query: { isSharedModel: true }
      });
    context.data = _.omit(data, 'model')
    return context;
  }

  const callExport = async () => {
    await modelService.patch(
      sharedModel.model._id.toString(),
      data.model,
      {
        ...context.params,
        accessToken: context.params.authentication?.accessToken || null,
        query: { isSharedModel: true },
        sharedModelId: context.id
      });
  }

  if (data.model.shouldStartFCStdExport) {
    if (sharedModel.canExportFCStd ) {
      await callExport();
    } else {
      throw new BadRequest('Field `canExportFCStd` must be true');
    }
  }
  if (data.model.shouldStartSTEPExport) {
    if (sharedModel.canExportSTEP ) {
      await callExport();
    } else {
      throw new BadRequest('Field `canExportSTEP` must be true');
    }
  }
  if (data.model.shouldStartSTLExport) {
    if (sharedModel.canExportSTL) {
      await callExport();
    } else {
      throw new BadRequest('Field `canExportSTL` must be true');
    }
  }
  if (data.model.shouldStartOBJExport) {
    if (sharedModel.canExportOBJ) {
      await callExport();
    } else {
      throw new BadRequest('Field `canExportOBJ` must be true');
    }
  }

  if (
    data.model.isExportFCStdGenerated ||
    data.model.isExportSTEPGenerated ||
    data.model.isExportSTLGenerated ||
    data.model.isExportOBJGenerated
  ) {
    await modelService.patch(
      sharedModel.model._id.toString(),
      data.model,
      {},
    );
  }

  context.data = _.omit(data, 'model')
  return context;
}

const createUserInstance = async (context) => {
  const { data, app } = context;
  const modelService = app.service('models');
  const uploadService = context.app.service('upload');
  const result = await modelService.find(
    { query: { sharedModelId: context.id, userId: context.params.user._id, isSharedModelAnonymousType: false }}
  );
  if (!result.data.length) {
    const sharedModel = await context.service.get(context.id);
    let dummyModel = null;
    if (sharedModel.dummyModelId) {
      dummyModel = await modelService.get(sharedModel.dummyModelId);
    } else {
      dummyModel = await modelService.get(sharedModel.cloneModelId);
    }

    let extension = dummyModel.generatedFileExtensionForViewer || 'FCSTD';
    const isGeneratedFileExists = await uploadService.checkFileExists(
      context.app.get('awsClientModelBucket'),
      `${dummyModel._id.toString()}_generated.${extension}`
    );
    const newModel = await modelService.create({
      'uniqueFileName': dummyModel.uniqueFileName,
      'custFileName': dummyModel.custFileName || dummyModel.file.custFileName,
      'shouldStartObjGeneration': !isGeneratedFileExists,
      'isObjGenerationInProgress': false,
      'isObjGenerated': isGeneratedFileExists,
      'errorMsg': dummyModel.errorMsg,
      'attributes': dummyModel.attributes,
      'isSharedModel': true,
      'sharedModelId': context.id.toString(),
      'isSharedModelAnonymousType': false,
      ...(dummyModel.generatedFileExtensionForViewer && {generatedFileExtensionForViewer: dummyModel.generatedFileExtensionForViewer}),
    }, {
      authentication: context.params.authentication,
    });

    if (isGeneratedFileExists) {
      await uploadService.copy(`${dummyModel._id.toString()}_generated.${extension}`, `${newModel._id.toString()}_generated.${extension}`);
    }

  } else if (!result.data[0].objUrl && !result.data[0].error) {
    // In case mesh was not generated earlier
    await modelService.patch(result.data[0]._id, { shouldStartObjGeneration: true }, context.params)
  }

  context.data = _.omit(data, 'shouldCreateInstance');
}
