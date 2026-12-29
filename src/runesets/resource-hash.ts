// SPDX-FileCopyrightText: 2026 RuneTree, LLC, Will Rudolph
// SPDX-License-Identifier: Apache-2.0

import {sha256Hex} from "./sha256.js";

/** SHA-256 of the exact resource bytes, lowercase hex. */
export function resourceSha256(bytes: Uint8Array): string {
  return sha256Hex(bytes);
}
