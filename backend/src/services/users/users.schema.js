// SPDX-FileCopyrightText: 2024 Ondsel <development@ondsel.com>
//
// SPDX-License-Identifier: AGPL-3.0-or-later

// // For more information about this file see https://dove.feathersjs.com/guides/cli/service.schemas.html
import { resolve, virtual } from '@feathersjs/schema'
import { Type, getValidator, querySyntax } from '@feathersjs/typebox'
import { ObjectIdSchema, StringEnum } from '@feathersjs/typebox'
import { passwordHash } from '@feathersjs/authentication-local'
import { dataValidator, queryValidator } from '../../validators.js'

import {organizationSummarySchema} from '../organizations/organizations.subdocs.schema.js';
import {
  agreementsAcceptedSchema, getConstraint, NotificationCadenceType, NotificationCadenceTypeMap, LensUsageType,
  SubscriptionConstraintsType,
  subscriptionDetailSchema,
  SubscriptionStateMap,
  SubscriptionType,
  SubscriptionTypeMap,
  userAccountingSchema, UserOrgSchema
} from "./users.subdocs.schema.js";
import {refNameHasher} from "../../refNameFunctions.js";
import {isAdminUser} from "../../hooks/is-user.js";
import {ObjectId} from "mongodb";
import {BadRequest} from "@feathersjs/errors";

// Main data model schema
export const userSchema = Type.Object(
  {
    _id: ObjectIdSchema(), // unlisted field

    // private fields
    email: Type.String({ format: "email"}),
    // file object created under default workspace when no workspace is mentioned in file payload.
    // This helps to support current frontend as it not supports shared-workspace feature yet.
    defaultWorkspaceId: ObjectIdSchema(),
    personalOrganization: organizationSummarySchema,
    currentOrganizationId: ObjectIdSchema(),
    notificationsId: ObjectIdSchema(),
    organizations: Type.Array(UserOrgSchema),
    password: Type.Optional(Type.String()),
    oauthProviders: Type.Optional(Type.Object({
      google: Type.Optional(Type.Object({
        id: Type.String(),
      })),
      github: Type.Optional(Type.Object({
        id: Type.String(),
      })),
      oidc: Type.Optional(Type.Object({
        id: Type.String(),
      })),
    })),
    name: Type.String(),
    firstName: Type.String(), // deprecated
    lastName: Type.String(), // deprecated
    subscriptionDetail: subscriptionDetailSchema,
    userAccounting: userAccountingSchema,
    // private fields (required by feathers-authentication-management)
    isVerified: Type.Boolean(),
    verifyToken: Type.Optional(Type.String()), // for Email
    verifyShortToken:	Type.Optional(Type.String()), // for SMS
    verifyExpires: Type.Optional(Type.Number()),
    verifyChanges: Type.Array(Type.String()),
    resetToken: Type.Optional(Type.String()), // for Email
    resetShortToken: Type.Optional(Type.String()), // for SMS
    resetExpires: Type.Number(),
    resetAttempts: Type.Number(),
    usageType: LensUsageType,

    // public fields
    username: Type.String(),
    createdAt: Type.Number(),
    tier: SubscriptionType,
    constraint: Type.Optional(SubscriptionConstraintsType),

    // unlisted fields (not private, but also not published on purpose)
    usernameHash: Type.Number(),
    updatedAt: Type.Number(),
    nextTier: Type.Optional(Type.Union([Type.Null(), SubscriptionType])), // non-null when a change is planned by the user.
    agreementsAccepted: Type.Optional(agreementsAcceptedSchema),
  },
  { $id: 'User', additionalProperties: false }
)
export const userValidator = getValidator(userSchema, dataValidator)
export const userResolver = resolve({
  tier: virtual(async (message, _context) => {
    return message.tier || SubscriptionTypeMap.unverified;
  }),
  nextTier: virtual(async (message, _context) => {
    return message.nextTier || null
  }),
  subscriptionDetail: virtual(async (message, _context) => {
    return message.subscriptionDetail || {
      state: SubscriptionStateMap.good,
      term: null,
      anniversary: null,
    }
  }),
  constraint: virtual(async (message, _context) => {
    return getConstraint(message);
  }),
})

export const userExternalResolver = resolve({
  // The password should never be visible externally
  password: async () => undefined,
  // Verification and reset tokens must only reach the user by email
  verifyToken: async () => undefined,
  verifyShortToken: async () => undefined,
  verifyExpires: async () => undefined,
  verifyChanges: async () => undefined,
  resetToken: async () => undefined,
  resetShortToken: async () => undefined,
  resetExpires: async () => undefined,
})

// Schema for creating new entries
export const userDataSchema = Type.Pick(userSchema, ['email', 'password', 'username', 'name', 'usageType', 'oauthProviders'], {
  $id: 'UserData'
})
export const userDataValidator = getValidator(userDataSchema, dataValidator)
export const userDataResolver = resolve({
  password: async (value, message, context) => {
    // Only hash password if provided (OAuth users may not have password)
    if (!value) {
      return undefined
    }
    // Use passwordHash resolver for password hashing
    const hashResolver = passwordHash({ strategy: 'local' })
    return await hashResolver(value, message, context)
  },
  createdAt: async () => Date.now(),
  updatedAt: async () => Date.now(),
  usernameHash: async (_value, message, _context) => {
    return refNameHasher(message.username)
  },
  tier: async () => SubscriptionTypeMap.unverified,
  constraint: async () => null, // DO NOT STORE constraints; they are to be derived
  nextTier: async () => null,
  isVerified: async (_value, message, _context) => {
    // OAuth users are auto-verified (OAuth providers verify emails)
    if (message.oauthProviders) {
      return true
    }
    return false
  },
  userAccounting: async (_value, _message, _context) => {
    return {
      ledgerBalances: {
        Cash: 0,
        ProcessorExpense: 0,
        UnearnedRevenue: 0,
        Revenue: 0,
        SalesReturnsAndAllowances: 0,
      },
      journal: [
        {
          transactionId: new ObjectId(),
          time: Date.now(),
          description: "CREATION OF NEW ACCOUNT; TIER SET TO Unverified",
          entries: [],
        }
      ],
    }
  },
})
export const userPublicFields = ['_id', 'name', 'username', 'tier', 'createdAt', 'defaultWorkspaceId'];

// Schema for updating existing entries
export const userPatchSchema = Type.Partial(userSchema, {
  $id: 'UserPatch'
})
export const userPatchValidator = getValidator(userPatchSchema, dataValidator)
export const userPatchResolver = resolve({
  // password: passwordHash({ strategy: 'local' }),  // this was doing a double-hash with feathers-authentication-management
  updatedAt: async () => Date.now(),
  constraint: async () => null, // DO NOT STORE constraints; they are to be derived
})

// Schema for allowed query properties
export const userQueryProperties = Type.Pick(userSchema, [
  '_id',
  'email',
  'username',
  'usernameHash',
  'name',
  'tier',
  'nextTier',
  'isVerified',
  'verifyToken',
  'verifyShortToken',
  'verifyExpires',
  'verifyChanges',
  'resetToken',
  'resetShortToken',
  'resetExpires',
  'resetAttempts',
  'constraint',
  'createdAt',
  'defaultWorkspaceId',
])
export const userQuerySchema = Type.Intersect(
  [
    querySyntax(userQueryProperties),
    // Add additional query properties here
    Type.Object({
      'publicInfo': Type.Optional(Type.String()),
      'getOnlyAccessTokenUser': Type.Optional(Type.String()),
      'oauthProviders.google.id': Type.Optional(Type.String()),
      'oauthProviders.github.id': Type.Optional(Type.String()),
      'oauthProviders.oidc.id': Type.Optional(Type.String()),
    }, { additionalProperties: false })
  ],
  { additionalProperties: false }
)
export const userQueryValidator = getValidator(userQuerySchema, queryValidator)
export const userQueryResolver = resolve({
  // If there is a user (e.g. with authentication) but not admin, they are only allowed to see their own data
  _id: async (value, user, context) => {
    if (context.params.user) {
      if (!(await isAdminUser(context)) || context.$getOnlyAccessTokenUser) {
        return context.params.user._id
      }
    }
    return value
  }
})


export const uniqueUserValidator = async (context) => {
  const userService = context.app.service('users');
  if (context.data.email) {
    const result = await userService.find({query: {email: context.data.email }});
    if (result.total > 0) {
      throw new BadRequest('Invalid: Email already taken', {
        errors: { email: 'Email already taken' }
      })
    }
  } else {
    throw new BadRequest('Invalid Parameters', { // do not trust the frontend for this
      errors: { email: 'Email address required' }
    })
  }
  if (context.data.username) {
    const hash = refNameHasher(context.data.username);
    const result = await userService.find({query: {usernameHash: hash }});
    if (result.total > 0) {
      throw new BadRequest('Invalid: Username already taken', {
        errors: { email: 'Username already taken' }
      })
    }
  } else {
    throw new BadRequest('Invalid Parameters', { // do not trust the frontend for this
      errors: { email: 'Username required' }
    })
  }
}
export const uniqueUserPatchValidator = async (context) => {
  const userService = context.app.service('users');
  if (context.data.email) {
    const result = await userService.find({query: {email: context.data.email}});
    if (result.total > 0) {
      throw new BadRequest('Invalid: Email already taken', {
        errors: {email: 'Email already taken'}
      })
    }
  }
  if (context.data.username) {
    const hash = refNameHasher(context.data.username);
    const result = await userService.find({query: {usernameHash: hash }});
    if (result.total > 0) {
      throw new BadRequest('Invalid: Username already taken', {
        errors: { email: 'Username already taken' }
      })
    }
  }
}
