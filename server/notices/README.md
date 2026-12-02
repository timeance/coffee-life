# Server dependency notices

Application: AGPL-3.0-only; see the root LICENSE. No commercial application code or flavour-wheel material was reused.

Direct dependencies, verified from the installed locked packages:

- better-sqlite3 13.2.0, MIT, copyright 2017 Joshua Wise. Full notice: better-sqlite3-LICENSE.txt. Its bundled SQLite 3.54.1 source disclaims copyright and is dedicated to the public domain; the notice remains in the dependency source.
- sharp 0.35.6, Apache-2.0, copyright 2013 Lovell Fuller and others. Full license: sharp-LICENSE.txt. sharp uses libvips and other native components; the platform package metadata additionally declares LGPL-3.0-or-later.

Windows x64 native component notices and exact versions are retained in sharp-win32-x64-LICENSE.txt, sharp-win32-x64-README.md and sharp-win32-x64-versions.json, copied unchanged from the installed 0.35.6 package. This includes a component-by-component license table. Windows native components are DLLs; do not remove their replacement/relinking ability when packaging.

The lockfile also records the following runtime dependencies: node-addon-api 8.9.2 (MIT), @img/colour 1.1.0 (MIT), detect-libc 2.1.2 (Apache-2.0), semver 7.8.6 (ISC), @emnapi/runtime 1.11.3 (MIT), tslib 2.9.1 (0BSD), and platform-specific @img packages (Apache-2.0 and/or LGPL-3.0-or-later). Their original notices remain with the installed packages. Linux libvips packages are version 1.3.5 in this lockfile; the platform selected by npm must retain its own notices and corresponding-source/relinking obligations. Windows verification does not certify a Linux binary distribution.

Upstream project locations for source and native component build recipes are recorded by the locked packages: WiseLibs/better-sqlite3, lovell/sharp, and lovell/sharp-libvips on GitHub. Preserve those package metadata and source links. Before distributing a built image, provide the exact native component source/build materials and required component notices for that image, in addition to the application's corresponding source. No image was built or published in this session.
