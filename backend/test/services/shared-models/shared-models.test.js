// SPDX-FileCopyrightText: 2024 Ondsel <development@ondsel.com>
//
// SPDX-License-Identifier: AGPL-3.0-or-later

// For more information about this file see https://dove.feathersjs.com/guides/cli/service.test.html
import assert from 'assert'
import { ObjectId } from 'mongodb'
import { app } from '../../../src/app.js'

describe('shared-models service', () => {
  it('registered the service', () => {
    const service = app.service('shared-models')

    assert.ok(service, 'Registered the service')
  })

  // See GHSA-82jj-4ph2-pmr2 for details.
  describe('find is limited to accessible share links', () => {
    const user = (name) => ({ _id: new ObjectId(), username: `${name}${new ObjectId()}`, name, organizations: [] })
    const owner = user('owner')
    const recipient = user('recipient')
    const member = user('member')
    const stranger = user('stranger')

    const organizationId = new ObjectId()
    const workspaceId = new ObjectId()
    const fileId = new ObjectId()
    const modelId = new ObjectId()

    const share = (protection, extra = {}) => ({
      _id: new ObjectId(), userId: owner._id, cloneModelId: modelId, protection, isActive: true, ...extra,
    })
    const shares = {
      listed: share('Listed'),
      inactiveListed: share('Listed', { isActive: false }),
      unlisted: share('Unlisted'),
      pin: share('Pin', { pin: '123456' }),
      direct: share('Direct', { directSharedTo: [{ _id: recipient._id, username: recipient.username, name: recipient.name }] }),
    }
    const nameOf = Object.fromEntries(Object.entries(shares).map(([name, s]) => [s._id.toString(), name]))

    const models = {}
    const findAs = async (caller, query = {}) => {
      const params = { provider: 'rest', query: { cloneModelId: modelId.toString(), $select: ['_id'], $paginate: false, ...query } }
      if (caller) {
        Object.assign(params, { authenticated: true, user: caller })
      }
      const result = await app.service('shared-models').find(params)
      return result.map(s => nameOf[s._id.toString()]).filter(Boolean).sort()
    }

    before(async () => {
      for (const service of ['users', 'organizations', 'workspaces', 'file', 'models', 'shared-models']) {
        models[service] = await app.service(service).getModel()
      }
      await models.users.insertMany([owner, recipient, member, stranger])
      await models.organizations.insertOne({ _id: organizationId, name: 'Test org', users: [] })
      await models.workspaces.insertOne({
        _id: workspaceId,
        organizationId,
        organization: { _id: organizationId, name: 'Test org', type: 'Open' },
        name: 'Test workspace',
        groupsOrUsers: [{ type: 'User', permission: 'write', groupOrUser: { _id: member._id } }],
      })
      await models.file.insertOne({ _id: fileId, custFileName: 'test.FCStd', workspace: { _id: workspaceId } })
      await models.models.insertOne({ _id: modelId, fileId })
      await models['shared-models'].insertMany(Object.values(shares))
    })

    after(async () => {
      await models.users.deleteMany({ _id: { $in: [owner, recipient, member, stranger].map(u => u._id) } })
      await models.organizations.deleteOne({ _id: organizationId })
      await models.workspaces.deleteOne({ _id: workspaceId })
      await models.file.deleteOne({ _id: fileId })
      await models.models.deleteOne({ _id: modelId })
      await models['shared-models'].deleteMany({ _id: { $in: Object.values(shares).map(s => s._id) } })
    })

    it('returns only active Listed links to anonymous callers', async () => {
      assert.deepStrictEqual(await findAs(null), ['listed'])
    })

    it('does not let anonymous callers search by PIN', async () => {
      assert.deepStrictEqual(await findAs(null, { pin: '123456' }), [])
    })

    it('returns Direct links to their recipients', async () => {
      assert.deepStrictEqual(await findAs(recipient), ['direct', 'listed'])
    })

    it('returns only active Listed links to other users', async () => {
      assert.deepStrictEqual(await findAs(stranger), ['listed'])
    })

    it('returns all of their own links to the owner', async () => {
      assert.deepStrictEqual(await findAs(owner), Object.keys(shares).sort())
    })

    it('returns all links on a model to members of its workspace', async () => {
      assert.deepStrictEqual(await findAs(member), Object.keys(shares).sort())
    })

    it('does not treat a query operator as a model ID', async () => {
      assert.deepStrictEqual(await findAs(member, { cloneModelId: { $in: [modelId] } }), ['listed'])
    })
  })
})
