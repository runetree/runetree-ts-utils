// SPDX-FileCopyrightText: 2026 RuneTree, LLC, Will Rudolph
// SPDX-License-Identifier: Apache-2.0

// Remove build output so files from an older source layout cannot be packed with a new build.
import {rm} from 'node:fs/promises';
await rm(new URL('../dist/', import.meta.url), {recursive: true, force: true});
