# Changelog

## [2.3.0](https://github.com/kuma0128/az2aws/compare/v2.2.5...v2.3.0) (2027-01-02)


### Features

* attest standalone release archives and checksums ([#360](https://github.com/kuma0128/az2aws/issues/360)) ([afd91a6](https://github.com/kuma0128/az2aws/commit/afd91a6bf784653ba586a74dbb72505ac978cf12))
* list AWS role ARNs without issuing credentials ([#358](https://github.com/kuma0128/az2aws/issues/358)) ([b490486](https://github.com/kuma0128/az2aws/commit/b4904867999eeb6b8ebef778b40cd0ee2d4accdd))

## [2.2.5](https://github.com/kuma0128/az2aws/compare/v2.2.4...v2.2.5) (2026-12-28)


### Bug Fixes

* keep the azaws session duration when configuring a profile ([#351](https://github.com/kuma0128/az2aws/issues/351)) ([c2874cd](https://github.com/kuma0128/az2aws/commit/c2874cd3fb530c5bc5fffdaccc65f7152ea765d8))
* package Windows standalone builds as ZIP archives ([#347](https://github.com/kuma0128/az2aws/issues/347)) ([8c71e03](https://github.com/kuma0128/az2aws/commit/8c71e03b2ce2b11b4498370dc8b73deeea389512))
* preserve concurrent edits when updating AWS profiles ([#350](https://github.com/kuma0128/az2aws/issues/350)) ([c19328d](https://github.com/kuma0128/az2aws/commit/c19328d300d1ad0b907b55014bfae3008fa240f0))
* preserve fragments in app IDs saved by azaws ([#346](https://github.com/kuma0128/az2aws/issues/346)) ([9c48eea](https://github.com/kuma0128/az2aws/commit/9c48eeaed55c11d9f03b637c1bedc4c0cd3f36fe))
* share credential refreshes, clean up Chrome, escape SAML and expand home paths ([#357](https://github.com/kuma0128/az2aws/issues/357)) ([a78a0fc](https://github.com/kuma0128/az2aws/commit/a78a0fc6d195687b2b6227a6178723d4c842cc62))
* validate update check versions before caching or display ([#353](https://github.com/kuma0128/az2aws/issues/353)) ([a3c25db](https://github.com/kuma0128/az2aws/commit/a3c25db8f591eafa5a5c5db19cc455f28aa6492c))

## [2.2.4](https://github.com/kuma0128/az2aws/compare/v2.2.3...v2.2.4) (2026-12-14)


### Bug Fixes

* navigate to the login page only after request interception is enabled ([#340](https://github.com/kuma0128/az2aws/issues/340)) ([a8f38b1](https://github.com/kuma0128/az2aws/commit/a8f38b197a83059c58591f39564293b993ebd90f))

## [2.2.3](https://github.com/kuma0128/az2aws/compare/v2.2.2...v2.2.3) (2026-12-11)


### Bug Fixes

* require explicit consent for login screenshots ([#314](https://github.com/kuma0128/az2aws/issues/314)) ([7bfd314](https://github.com/kuma0128/az2aws/commit/7bfd314bcd007d67d1a26e261bc8bd536921559e))
* retire the Chromium network service flag while accepting legacy commands ([#336](https://github.com/kuma0128/az2aws/issues/336)) ([5213c53](https://github.com/kuma0128/az2aws/commit/5213c53c4585edf322b2814f89b7283d21ed9dce))
* show the GitHub backend for mise binary updates and request the latest version ([#333](https://github.com/kuma0128/az2aws/issues/333)) ([88205d6](https://github.com/kuma0128/az2aws/commit/88205d6b847b7aca76b0be48476f42b1402e1dce))

## [2.2.2](https://github.com/kuma0128/az2aws/compare/v2.2.1...v2.2.2) (2026-10-26)


### Bug Fixes

* bundle Puppeteer for npm distribution ([2559189](https://github.com/kuma0128/az2aws/commit/25591893bb86b74fb904489e242295bfa259ac54))
* **deps-dev:** apply Vite and Vitest security patches ([#310](https://github.com/kuma0128/az2aws/issues/310)) ([23f5f3c](https://github.com/kuma0128/az2aws/commit/23f5f3c70d8560b7be667aa51780349fe35687cd))
* require Node.js releases patched for the eMudhra CA compromise ([#309](https://github.com/kuma0128/az2aws/issues/309)) ([ed8da76](https://github.com/kuma0128/az2aws/commit/ed8da769d875b393d0077528a5794a689d2f694d))

## [2.2.1](https://github.com/kuma0128/az2aws/compare/v2.2.0...v2.2.1) (2026-10-19)


### Bug Fixes

* report automatic role selection and restore proxy login ([#306](https://github.com/kuma0128/az2aws/issues/306)) ([a242841](https://github.com/kuma0128/az2aws/commit/a2428415a450d727247d5ba3925ba68d2b173f9c))

## [2.2.0](https://github.com/kuma0128/az2aws/compare/v2.1.0...v2.2.0) (2026-10-07)


### Features

* report the AWS role after no-prompt login ([#304](https://github.com/kuma0128/az2aws/issues/304)) ([d9ae37b](https://github.com/kuma0128/az2aws/commit/d9ae37bf0e1ca17ca5a86e5b901b3063688aa9ef))


### Bug Fixes

* **ci:** actions.lockでワークフローの依存関係を固定 ([#296](https://github.com/kuma0128/az2aws/issues/296)) ([2d297a5](https://github.com/kuma0128/az2aws/commit/2d297a5783b5f00be64ea8fb7f0c411f67bd4a1e))
* keep proxy credentials out of browser arguments ([#302](https://github.com/kuma0128/az2aws/issues/302)) ([c488374](https://github.com/kuma0128/az2aws/commit/c488374dba68e42d4f4429ae17139284b8756924))
* omit the profile from SSO success output ([#305](https://github.com/kuma0128/az2aws/issues/305)) ([9c75816](https://github.com/kuma0128/az2aws/commit/9c758166234e31a17d846b157b31bd73895e1f1e))
* use pipes for browser control ([#300](https://github.com/kuma0128/az2aws/issues/300)) ([db7a540](https://github.com/kuma0128/az2aws/commit/db7a54065eb154b38d15c87c85570fe7263fdab1))

## [2.1.0](https://github.com/kuma0128/az2aws/compare/v2.0.1...v2.1.0) (2026-09-17)


### Features

* add support for system Chromium.app on macOS ([#286](https://github.com/kuma0128/az2aws/issues/286)) ([1ef6cf1](https://github.com/kuma0128/az2aws/commit/1ef6cf1bfd30cf8c8f530df0ec4a1ef134ce809f))

## [2.0.1](https://github.com/kuma0128/az2aws/compare/v2.0.0...v2.0.1) (2026-09-15)


### Bug Fixes

* preserve AWS configuration and serialize credential refreshes ([#283](https://github.com/kuma0128/az2aws/issues/283)) ([3a7340a](https://github.com/kuma0128/az2aws/commit/3a7340af67b9a6ab27324fd1626aedb903eb7199))

## [2.0.0](https://github.com/kuma0128/az2aws/compare/v1.9.3...v2.0.0) (2026-09-01)


### ⚠ BREAKING CHANGES

* drive the installed system browser only, drop the bundled one ([#273](https://github.com/kuma0128/az2aws/issues/273))

### Features

* drive the installed system browser only, drop the bundled one ([#273](https://github.com/kuma0128/az2aws/issues/273)) ([6fe7e4d](https://github.com/kuma0128/az2aws/commit/6fe7e4dd99007a24f119929517980c44d9bb72a5))
* publish standalone single-executable binaries ([#274](https://github.com/kuma0128/az2aws/issues/274)) ([90cc7ac](https://github.com/kuma0128/az2aws/commit/90cc7ac8426f1cb729576d05099b134e2ca8cfd5))
* serve credential_process from a cache and auto-wire profiles ([#272](https://github.com/kuma0128/az2aws/issues/272)) ([49c16f7](https://github.com/kuma0128/az2aws/commit/49c16f74b2981753758c58d081ba170b0da35f56))


### Bug Fixes

* credential_process の実行時オプションを正しく認識する ([#275](https://github.com/kuma0128/az2aws/issues/275)) ([8761678](https://github.com/kuma0128/az2aws/commit/876167881ca9a0e66ba35f566ed8f1357c49b3f5))
* **docs:** simplify Azure tenant and app ID URI instructions ([#261](https://github.com/kuma0128/az2aws/issues/261)) ([b27d8f7](https://github.com/kuma0128/az2aws/commit/b27d8f703594cc84a562bbadd72f347e98e446cf))
* use triggering commit for release checkouts ([#276](https://github.com/kuma0128/az2aws/issues/276)) ([f0d3f2e](https://github.com/kuma0128/az2aws/commit/f0d3f2e4d7ded5e53477fc0b33eeb410a494e017))

## [1.9.3](https://github.com/kuma0128/az2aws/compare/v1.9.2...v1.9.3) (2026-07-04)


### Bug Fixes

* MFA code display and password re-prompts caused by the bundled headless browser ([#254](https://github.com/kuma0128/az2aws/issues/254)) ([99897b3](https://github.com/kuma0128/az2aws/commit/99897b39777c3978bec50831bd34dcce3ee1d74f))

## [1.9.2](https://github.com/kuma0128/az2aws/compare/v1.9.1...v1.9.2) (2026-07-02)


### Bug Fixes

* **deps:** resolve audit vulnerabilities in undici and esbuild ([#252](https://github.com/kuma0128/az2aws/issues/252)) ([2b12889](https://github.com/kuma0128/az2aws/commit/2b12889b2a2b6ba8fc289442986836e002f5c76f))
* support docker-only release publishing ([#246](https://github.com/kuma0128/az2aws/issues/246)) ([7463ce1](https://github.com/kuma0128/az2aws/commit/7463ce11a33ff4c6728fa8d66d9f906a57d5c0c3))

## [1.9.1](https://github.com/kuma0128/az2aws/compare/v1.9.0...v1.9.1) (2026-06-16)


### Bug Fixes

* **deps:** bump commander from 14.0.3 to 15.0.0 ([f07f11b](https://github.com/kuma0128/az2aws/commit/f07f11b82cdfffb9b990c8058f4b2a01e3bcf35b))

## [1.9.0](https://github.com/kuma0128/az2aws/compare/v1.8.1...v1.9.0) (2026-05-21)


### Features

* Enable Stay logged in by default ([#222](https://github.com/kuma0128/az2aws/issues/222)) ([7c027dc](https://github.com/kuma0128/az2aws/commit/7c027dcad1b5d40b35e74e39844d2157137468e8))
* suggest gui mode when cli login stalls ([#215](https://github.com/kuma0128/az2aws/issues/215)) ([f4a5850](https://github.com/kuma0128/az2aws/commit/f4a58504b0802d39781abf2352f70a81248ac08e))
* support azaws-compatible profiles ([#214](https://github.com/kuma0128/az2aws/issues/214)) ([20f1ecb](https://github.com/kuma0128/az2aws/commit/20f1ecbb0926f24bb6bba166b97eb10b39d91c95))

## [1.8.1](https://github.com/kuma0128/az2aws/compare/v1.8.0...v1.8.1) (2026-05-07)


### Bug Fixes

* **update-notifier:** shorten cache TTL to 6 hours ([#207](https://github.com/kuma0128/az2aws/issues/207)) ([4112845](https://github.com/kuma0128/az2aws/commit/411284573c6609832ec63914f7cfc2ff44eb2340))

## [1.8.0](https://github.com/kuma0128/az2aws/compare/v1.7.0...v1.8.0) (2026-04-27)


### Features

* show saved credential usage details ([#206](https://github.com/kuma0128/az2aws/issues/206)) ([04855cf](https://github.com/kuma0128/az2aws/commit/04855cf18e42f84ec2d639c825b0b6233730c3a0))


### Bug Fixes

* **login:** retry managed profile reset on Windows lock errors ([#199](https://github.com/kuma0128/az2aws/issues/199)) ([a4ad1c7](https://github.com/kuma0128/az2aws/commit/a4ad1c76d0f193cee16f17319e47449c6b5cba44))
* **login:** skip non-az2aws profiles in --all-profiles ([#196](https://github.com/kuma0128/az2aws/issues/196)) ([0dc6820](https://github.com/kuma0128/az2aws/commit/0dc6820775ebf03637dda78a899e0e2c16c25561))
* outdated references in README and docker-launch.sh ([#192](https://github.com/kuma0128/az2aws/issues/192)) ([79421ae](https://github.com/kuma0128/az2aws/commit/79421ae4c6c734cb81b37fde6a457e2b9c0752e8))


### Performance Improvements

* switch CI to Corepack and drop manual pnpm store cache ([a27b64c](https://github.com/kuma0128/az2aws/commit/a27b64c4183382a10618a6dfcae0ccf803261894))

## [1.7.0](https://github.com/kuma0128/az2aws/compare/v1.6.2...v1.7.0) (2026-04-13)


### Features

* add credential_process output mode ([#95](https://github.com/kuma0128/az2aws/issues/95)) ([2a3e66f](https://github.com/kuma0128/az2aws/commit/2a3e66fcd19fd461dd2f84fc32caa383fb56990c))
* add macOS CI coverage and separate E2E job ([#183](https://github.com/kuma0128/az2aws/issues/183)) ([cf617f8](https://github.com/kuma0128/az2aws/commit/cf617f899b5d2ba88650f7ffd26c3195dc32c695))
* Use Windows app-data conventions for update notifier cache ([#180](https://github.com/kuma0128/az2aws/issues/180)) ([8383ae4](https://github.com/kuma0128/az2aws/commit/8383ae46a468630ce531cc9df0dd7d64f115e49c))


### Bug Fixes

* --no-prompt on account selection screen ([#173](https://github.com/kuma0128/az2aws/issues/173)) ([07c833f](https://github.com/kuma0128/az2aws/commit/07c833ff8a4553b8c32ed7841b3544776c41f907))
* clear password input before typing to prevent appending ([#171](https://github.com/kuma0128/az2aws/issues/171)) ([dfb0d65](https://github.com/kuma0128/az2aws/commit/dfb0d65c85fdb3a38bbc2d6ccdbd492f18e97c25))
* enforce whole number validation for session duration hours ([#167](https://github.com/kuma0128/az2aws/issues/167)) ([0bc7fb4](https://github.com/kuma0128/az2aws/commit/0bc7fb4f187dad422f08a42ece57a4b04138c51d))
* PATH handling when installing Chrome in CI workflow ([#184](https://github.com/kuma0128/az2aws/issues/184)) ([f6fd008](https://github.com/kuma0128/az2aws/commit/f6fd008a65f7c722b78ae65121e1e20f421dc232))
* support custom AWS config parent directories ([#172](https://github.com/kuma0128/az2aws/issues/172)) ([19753dd](https://github.com/kuma0128/az2aws/commit/19753dd769f31a72b4e0bdb84acf9638c1cd67f7))

## [1.6.2](https://github.com/kuma0128/az2aws/compare/v1.6.1...v1.6.2) (2026-04-10)


### Bug Fixes

* **deps:** remove unnecessary dependency for security hardening ([#156](https://github.com/kuma0128/az2aws/issues/156)) ([b1ac64d](https://github.com/kuma0128/az2aws/commit/b1ac64d358197db094603dbc948c5f49cfa78c88))

## [1.6.1](https://github.com/kuma0128/az2aws/compare/v1.6.0...v1.6.1) (2026-04-02)


### Bug Fixes

* pin transitive security dependency versions ([#149](https://github.com/kuma0128/az2aws/issues/149)) ([cf224df](https://github.com/kuma0128/az2aws/commit/cf224dfaee28a8f1ef0a183c94ddf843d9b7d928))

## [1.6.0](https://github.com/kuma0128/az2aws/compare/v1.5.0...v1.6.0) (2026-03-17)


### Features

* add incognito mode option ([#97](https://github.com/kuma0128/az2aws/issues/97)) ([01d5f98](https://github.com/kuma0128/az2aws/commit/01d5f98897795eca9cef1b372284ac0a8c24b840))
* notify new available version ([#137](https://github.com/kuma0128/az2aws/issues/137)) ([c204bae](https://github.com/kuma0128/az2aws/commit/c204bae4ec57ea0b63d01d5d6c963951f8341318))


### Bug Fixes

* update dependencies and add Dependabot config ([#120](https://github.com/kuma0128/az2aws/issues/120)) ([c500dd0](https://github.com/kuma0128/az2aws/commit/c500dd06fd4c799bde467d069ec03ac244967542))
* update workflows to use pnpm cache and remove standalone option ([#119](https://github.com/kuma0128/az2aws/issues/119)) ([8d759c3](https://github.com/kuma0128/az2aws/commit/8d759c34d8d04211325cfba56692e2cbc55cfe51))

## [1.5.0](https://github.com/kuma0128/az2aws/compare/v1.4.0...v1.5.0) (2026-02-12)


### Features

* optimize Docker image build ([#105](https://github.com/kuma0128/az2aws/issues/105)) ([fc7f491](https://github.com/kuma0128/az2aws/commit/fc7f491a3d3029f3dbca750b984cbb3b5ea4bd3a))


### Bug Fixes

* handle TargetCloseError from incompatible browser profile ([#117](https://github.com/kuma0128/az2aws/issues/117)) ([d5c1752](https://github.com/kuma0128/az2aws/commit/d5c17521cd179891a13c8285d451ad353b47bc71))

## [1.4.0](https://github.com/kuma0128/az2aws/compare/v1.3.0...v1.4.0) (2026-02-12)


### Features

* add GovCloud region warning ([#104](https://github.com/kuma0128/az2aws/issues/104)) ([1e169cc](https://github.com/kuma0128/az2aws/commit/1e169cc77c35a5453728f71952aa4201842c8430))


### Bug Fixes

* honor http_proxy for browser and STS ([#92](https://github.com/kuma0128/az2aws/issues/92)) ([0e002ae](https://github.com/kuma0128/az2aws/commit/0e002ae362466cd9434bb364150bf54227738225))


### Performance Improvements

* optimize keyboard input clearing with select + backspace ([#116](https://github.com/kuma0128/az2aws/issues/116)) ([84b4cfb](https://github.com/kuma0128/az2aws/commit/84b4cfbef32917a6f6d2f9ef56d5a13b09a91f3a))
* replace lodash with native array methods ([#115](https://github.com/kuma0128/az2aws/issues/115)) ([f61786f](https://github.com/kuma0128/az2aws/commit/f61786f0ab1f215d351fe3ddba15d22cfb048198))

## [1.3.0](https://github.com/kuma0128/az2aws/compare/v1.2.0...v1.3.0) (2026-01-27)


### Features

* Add Comprehensive Loginstate Tests and Implementation ([#110](https://github.com/kuma0128/az2aws/issues/110)) ([09fce50](https://github.com/kuma0128/az2aws/commit/09fce501050731e2b0e5063ef8d2d5e4076827a1))


### Bug Fixes

* Apply Prettier formatting and add region logging to login functions ([#109](https://github.com/kuma0128/az2aws/issues/109)) ([26a5ef6](https://github.com/kuma0128/az2aws/commit/26a5ef636014f56ad77813f42e866a25b08be2f3))
* clarify session duration validation message ([#91](https://github.com/kuma0128/az2aws/issues/91)) ([22d87ec](https://github.com/kuma0128/az2aws/commit/22d87ec57318c6dc69d09e098d7e123d07df882e))
* correct typo 'occured' to 'occurred' in error message ([#86](https://github.com/kuma0128/az2aws/issues/86)) ([b0a75d2](https://github.com/kuma0128/az2aws/commit/b0a75d2c7cecaef7888d17a9880bcd63000713b8))
* enforce defaults for no-prompt role selection ([#90](https://github.com/kuma0128/az2aws/issues/90)) ([bea40f6](https://github.com/kuma0128/az2aws/commit/bea40f64a9dc6851b34a396fdd315752669c1d9d))

## [1.2.0](https://github.com/kuma0128/az2aws/compare/v1.1.3...v1.2.0) (2026-01-22)


### Features

* Add version flag to CLI command ([#67](https://github.com/kuma0128/az2aws/issues/67)) ([b89290f](https://github.com/kuma0128/az2aws/commit/b89290fe16d554f6a8a1bf09df0194a64d692b55))


### Bug Fixes

* Add default duration of 1 hour if parsing fails ([#70](https://github.com/kuma0128/az2aws/issues/70)) ([337d12c](https://github.com/kuma0128/az2aws/commit/337d12c90ab0eccf4034bd438ecfb2f0ad98db47))
* Fix SAML assertion decoding to use UTF-8 encoding ([#72](https://github.com/kuma0128/az2aws/issues/72)) ([14e44a7](https://github.com/kuma0128/az2aws/commit/14e44a7ffe19e48177078aa6d87feb7e8ecf0c94))
* resolve --no-verify-ssl and proxy settings conflict ([#73](https://github.com/kuma0128/az2aws/issues/73)) ([3fd9adf](https://github.com/kuma0128/az2aws/commit/3fd9adf6dd39109bb428b56215200ad1df3752a9))

## [1.1.3](https://github.com/kuma0128/az2aws/compare/v1.1.2...v1.1.3) (2026-01-19)


### Bug Fixes

* snapcraft deploy flow ([#65](https://github.com/kuma0128/az2aws/issues/65)) ([a4a41d7](https://github.com/kuma0128/az2aws/commit/a4a41d79c3142762f3d593796c8bf31b558bb8fe))

## [1.1.2](https://github.com/kuma0128/az2aws/compare/v1.1.1...v1.1.2) (2026-01-19)


### Bug Fixes

* snapcraft deploy flow ([#61](https://github.com/kuma0128/az2aws/issues/61)) ([48cff62](https://github.com/kuma0128/az2aws/commit/48cff6225ef79050137ad815f1dd5bacb4f9131f))
* Unreachable code in account selection logic ([#63](https://github.com/kuma0128/az2aws/issues/63)) ([eb1f0de](https://github.com/kuma0128/az2aws/commit/eb1f0de464ad5d991c82d2982abf9b0ffd9a7b49))

## [1.1.1](https://github.com/kuma0128/az2aws/compare/v1.1.0...v1.1.1) (2026-01-19)


### Bug Fixes

* update Snapcraft config to use npm plugin ([#59](https://github.com/kuma0128/az2aws/issues/59)) ([e574441](https://github.com/kuma0128/az2aws/commit/e57444187fc37460c3838d973c28563fe9e13913))

## [1.1.0](https://github.com/kuma0128/az2aws/compare/v1.0.2...v1.1.0) (2026-01-09)


### Features

* Add --disable-gpu ([#257](https://github.com/aws-azure-login/aws-azure-login/issues/257)) ([95f00d3](https://github.com/aws-azure-login/aws-azure-login/commit/95f00d345dd55b759e33963edd74fecf06ca40d5))


### Bug Fixes

* display authentication code ([#250](https://github.com/aws-azure-login/aws-azure-login/issues/250)) ([21574d0](https://github.com/aws-azure-login/aws-azure-login/commit/21574d056b935bc44a8f6585e443985679267a28))
* not printing authentication code when description message not match ([#363](https://github.com/aws-azure-login/aws-azure-login/issues/363)) ([8069ffe](https://github.com/aws-azure-login/aws-azure-login/commit/8069ffe2d9d0695fa5b7250dea5057834b308b8c))
