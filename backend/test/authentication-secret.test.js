// SPDX-FileCopyrightText: 2026 FreeCAD Project Association
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from 'assert'
import { assertAuthenticationSecret, MIN_SECRET_LENGTH } from '../src/authentication-secret.js'

describe('assertAuthenticationSecret', () => {
  const rejects = (config, pattern) => assert.throws(() => assertAuthenticationSecret(config), pattern)

  it('rejects a missing authentication section', () => rejects(undefined, /not set/))
  it('rejects a missing secret', () => rejects({}, /not set/))
  it('rejects an empty secret', () => rejects({ secret: '' }, /not set/))
  it('rejects a blank secret', () => rejects({ secret: '   ' }, /not set/))
  it('rejects a non-string secret', () => rejects({ secret: 12345 }, /not set/))

  it('rejects the former default secret', () =>
    rejects({ secret: '+vSwEKToEP8tqPaxY77hQpRLytxTN3XT' }, /former default/))

  it('rejects a short secret', () =>
    rejects({ secret: 'x'.repeat(MIN_SECRET_LENGTH - 1) }, /shorter than/))

  it('accepts a long random secret', () =>
    assert.doesNotThrow(() => assertAuthenticationSecret({ secret: 'x'.repeat(MIN_SECRET_LENGTH) })))
})
