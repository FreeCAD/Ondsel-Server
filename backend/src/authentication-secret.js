// SPDX-FileCopyrightText: 2026 FreeCAD Project Association
//
// SPDX-License-Identifier: AGPL-3.0-or-later

// The value that config/default.json shipped through 1.2.0. It is public, so a
// server still using it accepts tokens that anyone can sign (GHSA-gg92-c7rx-wwv7).
const FORMER_DEFAULT_SECRET = '+vSwEKToEP8tqPaxY77hQpRLytxTN3XT'

export const MIN_SECRET_LENGTH = 32

/**
 * Throw unless the JWT signing secret is set, long enough, and not the former
 * shipped default. Runs synchronously while app.js is imported, so the server
 * and the migration runner both stop before they can issue or accept a token.
 */
export const assertAuthenticationSecret = (authenticationConfig) => {
  const secret = authenticationConfig?.secret
  const howToFix =
    'Set FEATHERS_SECRET to a random value, for example the output of ' +
    '`openssl rand -base64 48`, and make sure it reaches the backend ' +
    '(with Docker Compose, put it in .env). Changing it signs every user out.'

  if (typeof secret !== 'string' || secret.trim() === '') {
    throw new Error(`The JWT signing secret (authentication.secret) is not set. ${howToFix}`)
  }
  if (secret === FORMER_DEFAULT_SECRET) {
    throw new Error(
      'The JWT signing secret (authentication.secret) is the former default from ' +
        `config/default.json, which is public. ${howToFix}`
    )
  }
  if (secret.length < MIN_SECRET_LENGTH) {
    throw new Error(
      `The JWT signing secret (authentication.secret) is shorter than ${MIN_SECRET_LENGTH} characters. ${howToFix}`
    )
  }
}
