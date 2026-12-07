// SPDX-FileCopyrightText: 2023-2026 Will Rudolph
// SPDX-License-Identifier: Apache-2.0

import {defineConfig} from 'vitest/config';
export default defineConfig({test:{environment:'node',include:['test/**/*.test.ts','test/**/*.test.mjs'],exclude:['**/node_modules/**','**/corpus*/**','**/*corpus*','**/conformance*/**','**/*conformance*']}});
