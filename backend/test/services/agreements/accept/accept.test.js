// SPDX-FileCopyrightText: 2024 Ondsel <development@ondsel.com>
//
// SPDX-License-Identifier: AGPL-3.0-or-later

// For more information about this file see https://dove.feathersjs.com/guides/cli/service.test.html
import assert from 'assert'
import { ObjectId } from 'mongodb'
import { app } from '../../../../src/app.js'

describe('agreements/accept service', () => {
  it('registered the service', () => {
    const service = app.service('agreements/accept')

    assert.ok(service, 'Registered the service')
  })

  // See GHSA-5j2v-cfpc-rgcp for details.
  describe('acceptance is limited to the authenticated user', () => {
    const version = `test-${new ObjectId()}`
    // The victim's _id is generated first, so it is lower and `{ $ne: null }` matches it rather than the caller.
    const victim = { _id: new ObjectId(), email: `victim-${version}@example.com`, username: `victim${version}`, name: 'Victim', organizations: [] }
    const caller = { _id: new ObjectId(), email: `caller-${version}@example.com`, username: `caller${version}`, name: 'Caller', organizations: [] }
    const agreementId = new ObjectId()
    let usersModel, agreementsModel

    const acceptAs = (user, userId) => app.service('agreements/accept').create(
      { userId, category: 'terms-of-service', version, newAccount: false },
      { provider: 'rest', authenticated: true, user }
    )
    const acceptedVersion = async (user) =>
      (await usersModel.findOne({ _id: user._id }))?.agreementsAccepted?.currentTermsOfServiceVersion

    before(async () => {
      usersModel = await app.service('users').getModel()
      agreementsModel = await app.service('agreements').getModel()
      await usersModel.insertMany([victim, caller])
      await agreementsModel.insertOne({
        _id: agreementId,
        category: 'terms-of-service',
        current: {
          agreementDocId: new ObjectId(),
          title: 'Terms of Service',
          effective: Date.now(),
          deprecated: null,
          version,
          markdownContent: 'Test terms',
          docPostedAt: Date.now(),
        },
        history: [],
      })
    })

    afterEach(async () => {
      await usersModel.updateMany({ _id: { $in: [caller._id, victim._id] } }, { $unset: { agreementsAccepted: '' } })
    })

    after(async () => {
      await usersModel.deleteMany({ _id: { $in: [caller._id, victim._id] } })
      await agreementsModel.deleteOne({ _id: agreementId })
    })

    it('rejects unauthenticated requests', async () => {
      await assert.rejects(
        () => app.service('agreements/accept').create(
          { userId: victim._id.toString(), category: 'terms-of-service', version, newAccount: false },
          { provider: 'rest' }
        ),
        { name: 'NotAuthenticated' }
      )
      assert.strictEqual(await acceptedVersion(victim), undefined)
    })

    it('records acceptance for the caller', async () => {
      await acceptAs(caller, caller._id.toString())
      assert.strictEqual(await acceptedVersion(caller), version)
    })

    for (const [label, userId] of [
      ['another user\'s ID', () => victim._id.toString()],
      ['a query operator', () => ({ $ne: null })],
    ]) {
      it(`ignores ${label} as userId`, async () => {
        await acceptAs(caller, userId())
        assert.strictEqual(await acceptedVersion(caller), version)
        assert.strictEqual(await acceptedVersion(victim), undefined)
      })
    }
  })
})
