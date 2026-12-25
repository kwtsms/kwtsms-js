# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- ERR038 and the list of blocked numbers in the send result.

### Fixed
- Bug fixes.
- Message cleaning keeps text such as "1 < 2", and phone numbers with digits other than 0-9, Arabic or Persian are refused.
- Phone numbers: the domestic trunk zero after the country code is now removed.
- A send answered with a kwtSMS error code and HTTP 5xx now returns that code, not `UNKNOWN_OUTCOME`, and the `clientRef` can be used again.
- A send to more than 200 numbers with a `clientRef` returns an error and sends nothing. Before, the reference was ignored.
- A send to more than 200 numbers where no batch was accepted and at least one has no answer now returns `UNKNOWN_OUTCOME` as its code.
- The same `clientRef` with other numbers, message, sender ID or test flag now returns `REFERENCE_REUSED` and sends nothing. Before, it returned the first result and the new message was silently not sent.
- A `clientRef` whose send is still running is no longer dropped by the 1000-reference limit.

## [0.7.1] - 2026-12-24

### Changed
- The client writes a log file only when you give it a path. If you want a log, use a full path outside any web folder. A path that you already set in `KWTSMS_LOG_FILE` stays in use. Delete any `kwtsms.log` that an older version left in your project folder.

## [0.7.0] - 2026-12-20

### Added
- Unknown outcome: a send that may have reached kwtSMS without an answer returns UNKNOWN_OUTCOME and is never retried automatically.
- Optional client_ref: a repeated send with the same reference is not sent twice.
- Error codes ERR034, ERR035, ERR036, ERR037 (HTTPS required).
- KWTSMS_TEST_MODE also accepts true, yes and on (any case).

### Fixed
- Bug fixes.

### Changed
- Credit values use the exact decimal values when the API sends them.

## [0.6.0] - 2026-11-06

### Added
- Client identifies itself with name and version; optional `appName` option.

### Changed
- Package author and license holder are now kwtSMS.

## [0.5.2] - 2026-03-13

### Fixed

- Bug fixes.

## [0.5.1] - 2026-03-13

### Fixed

- Bug fixes.

## [0.5.0] - 2026-03-13

### Removed

- Built-in CLI. The dedicated [kwtsms-cli](https://github.com/kwtsms/kwtsms-cli) package replaces it.

## [0.4.0] - 2026-03-13

### Added

- Country-specific phone validation.
- `maskPhone()` helper.
- `PhoneRule` TypeScript type.

### Changed

- `validatePhoneInput()` gives country-level messages and handles a redundant leading zero.

## [0.3.0] - 2026-03-07

### Added

- `status(msgId)` method.
- `kwtsms status` CLI command.
- Raw API example.
- New README sections.

### Changed

- README expanded to match other kwtSMS client libraries.

### Fixed

- Bug fixes.

## [0.2.2] - 2026-03-05

### Added

- CI, CodeQL and Dependabot workflows.
- `SECURITY.md`.

### Changed

- Minimum Node.js version raised from 16 to 18.
- npm keywords expanded.

## [0.2.1] - 2026-03-05

### Added

- Production OTP example with database and CAPTCHA adapters and framework wiring.

### Fixed

- Bug fixes.

## [0.2.0] - 2026-03-05

### Added

- Duplicate numbers are sent once.
- Error fields on bulk send results.
- New unit tests.

### Fixed

- Bug fixes.

## [0.1.2] - 2026-03-04

### Added

- Automatic npm publish on tag.

### Fixed

- Bug fixes.

## [0.1.1] - 2026-03-04

### Fixed

- Bug fixes.

## [0.1.0] - 2026-03-04

Initial release of the `kwtsms` JavaScript/TypeScript client library.

### Added

- `KwtSMS` client with `fromEnv()`, `verify()`, `balance()`, `send()`, `validate()`, `senderids()` and `coverage()`
- Bulk send with automatic batching and retry
- Phone normalization and message cleaning
- Error code map with fix hints
- JSONL logging
- `.env` loader
- CLI (`kwtsms`)
- Dual ESM + CJS output with TypeScript declarations
- Zero runtime dependencies

[Unreleased]: https://github.com/kwtsms/kwtsms-js/compare/v0.5.1...HEAD
[0.5.1]: https://github.com/kwtsms/kwtsms-js/compare/v0.5.0...v0.5.1
[0.5.0]: https://github.com/kwtsms/kwtsms-js/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/kwtsms/kwtsms-js/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/kwtsms/kwtsms-js/compare/v0.2.2...v0.3.0
[0.2.2]: https://github.com/kwtsms/kwtsms-js/compare/v0.2.1...v0.2.2
[0.2.1]: https://github.com/kwtsms/kwtsms-js/compare/v0.2.0...v0.2.1
[0.2.0]: https://github.com/kwtsms/kwtsms-js/compare/v0.1.2...v0.2.0
[0.1.2]: https://github.com/kwtsms/kwtsms-js/compare/v0.1.1...v0.1.2
[0.1.1]: https://github.com/kwtsms/kwtsms-js/releases/tag/v0.1.1
