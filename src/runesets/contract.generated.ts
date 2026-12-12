// SPDX-FileCopyrightText: 2023-2026 Will Rudolph
// SPDX-License-Identifier: Apache-2.0

// Generated from contracts/runesets; do not edit.
export const algorithms = {
  "rulesDigest": {
    "domain": "runetree-rules-digest-v1",
    "algorithm": "sha256",
    "encoding": "lowercase-hex",
    "prefix": "domain line, then canonical rules projection"
  },
  "resourceHash": {
    "algorithm": "sha256",
    "encoding": "lowercase-hex",
    "input": "exact-file-bytes"
  }
} as const;

export const identities = {
  "hosting": {
    "operative": false,
    "origin": null,
    "catalogPath": "/runesets/index.json",
    "releasePath": "/runesets/{family}/{release}/"
  },
  "release": {
    "first": 1,
    "published": null
  },
  "families": [
    {
      "family": "runeset-definition",
      "name": "RuneSet Definition",
      "uniqId": "81c385ee-73a0-420d-899b-b229b3eaacea",
      "purpose": "Structured RuneSet declarations, relationships, constraints, and properties"
    }
  ]
} as const;

export const idRegistry = {
  "coreLimits": {
    "package": "runetree",
    "version": "0.9.5-beta.3",
    "runeIdSlots": 64,
    "fieldIdSlots": 128,
    "reservedRuneIds": [
      0
    ],
    "reservedFieldIds": [
      0,
      1
    ],
    "maxUserRunes": 63,
    "maxUserFields": 126
  },
  "definition": {
    "runeIdRange": [
      1,
      16
    ],
    "fieldIdRange": [
      2,
      49
    ],
    "runeContiguity": "User rune IDs in one RuneSet are exactly 1..n with no gaps. The standalone vocabulary uses 1..6. A composed vocabulary inserts inert reserved runes through the end of the definition rune block so a family rune can start at the family block without a gap.",
    "fieldContiguity": "User field IDs in one RuneSet are exactly 2..n with no gaps. The standalone vocabulary uses the assigned definition fields. A composed vocabulary inserts inert reserved fields through the end of the definition field block so a family field can start at the family block without a gap.",
    "runes": [
      {
        "id": 1,
        "name": "RuneSetDefinition",
        "childKeys": "named",
        "children": [
          "FieldDefinition",
          "RuneDefinition"
        ]
      },
      {
        "id": 2,
        "name": "FieldDefinition",
        "childKeys": "indexed",
        "children": [
          "FieldConstraint"
        ]
      },
      {
        "id": 3,
        "name": "RuneDefinition",
        "childKeys": "indexed",
        "children": [
          "RuneProperty"
        ]
      },
      {
        "id": 4,
        "name": "FieldConstraint",
        "childKeys": "indexed",
        "children": [
          "ConstraintValue"
        ]
      },
      {
        "id": 5,
        "name": "ConstraintValue",
        "childKeys": "named",
        "children": []
      },
      {
        "id": 6,
        "name": "RuneProperty",
        "childKeys": "named",
        "children": []
      }
    ],
    "fields": [
      {
        "id": 2,
        "key": "schemaId",
        "type": "str",
        "required": true,
        "runes": [
          "RuneSetDefinition"
        ]
      },
      {
        "id": 3,
        "key": "definitionVersion",
        "type": "numb",
        "required": false,
        "runes": [
          "RuneSetDefinition"
        ]
      },
      {
        "id": 4,
        "key": "definitionLang",
        "type": "str",
        "required": false,
        "runes": [
          "RuneSetDefinition"
        ]
      },
      {
        "id": 5,
        "key": "fieldId",
        "type": "uint32",
        "required": true,
        "runes": [
          "FieldDefinition"
        ]
      },
      {
        "id": 6,
        "key": "fieldKey",
        "type": "str",
        "required": true,
        "runes": [
          "FieldDefinition"
        ]
      },
      {
        "id": 7,
        "key": "fieldType",
        "type": "str",
        "required": true,
        "runes": [
          "FieldDefinition"
        ]
      },
      {
        "id": 8,
        "key": "fieldRequired",
        "type": "bool",
        "required": false,
        "runes": [
          "FieldDefinition"
        ]
      },
      {
        "id": 9,
        "key": "constraintPresent",
        "type": "bool",
        "required": false,
        "runes": [
          "FieldDefinition"
        ]
      },
      {
        "id": 10,
        "key": "runeId",
        "type": "uint32",
        "required": true,
        "runes": [
          "RuneDefinition"
        ]
      },
      {
        "id": 11,
        "key": "runeName",
        "type": "str",
        "required": true,
        "runes": [
          "RuneDefinition"
        ]
      },
      {
        "id": 12,
        "key": "fieldIds",
        "type": "ary-num",
        "required": false,
        "runes": [
          "RuneDefinition"
        ]
      },
      {
        "id": 13,
        "key": "parentIds",
        "type": "ary-num",
        "required": false,
        "runes": [
          "RuneDefinition"
        ]
      },
      {
        "id": 14,
        "key": "childIds",
        "type": "ary-num",
        "required": false,
        "runes": [
          "RuneDefinition"
        ]
      },
      {
        "id": 15,
        "key": "extendIds",
        "type": "ary-num",
        "required": false,
        "runes": [
          "RuneDefinition"
        ]
      },
      {
        "id": 16,
        "key": "minCount",
        "type": "uint32",
        "required": false,
        "runes": [
          "RuneDefinition"
        ]
      },
      {
        "id": 17,
        "key": "maxCount",
        "type": "uint32",
        "required": false,
        "runes": [
          "RuneDefinition"
        ]
      },
      {
        "id": 18,
        "key": "childKeys",
        "type": "str",
        "required": false,
        "runes": [
          "RuneDefinition"
        ]
      },
      {
        "id": 19,
        "key": "dataInfo",
        "type": "bool",
        "required": false,
        "runes": [
          "RuneDefinition"
        ]
      },
      {
        "id": 20,
        "key": "propsPresent",
        "type": "bool",
        "required": false,
        "runes": [
          "RuneDefinition"
        ]
      },
      {
        "id": 21,
        "key": "keyword",
        "type": "str",
        "required": true,
        "runes": [
          "FieldConstraint"
        ]
      },
      {
        "id": 22,
        "key": "valueKind",
        "type": "str",
        "required": true,
        "runes": [
          "ConstraintValue",
          "RuneProperty"
        ]
      },
      {
        "id": 23,
        "key": "stringValue",
        "type": "str",
        "required": false,
        "runes": [
          "ConstraintValue",
          "RuneProperty"
        ]
      },
      {
        "id": 24,
        "key": "numberValue",
        "type": "numb",
        "required": false,
        "runes": [
          "ConstraintValue",
          "RuneProperty"
        ]
      },
      {
        "id": 25,
        "key": "booleanValue",
        "type": "bool",
        "required": false,
        "runes": [
          "ConstraintValue",
          "RuneProperty"
        ]
      },
      {
        "id": 26,
        "key": "propertyKey",
        "type": "str",
        "required": true,
        "runes": [
          "RuneProperty"
        ]
      }
    ]
  },
  "familyBlock": {
    "runeIdRange": [
      17,
      63
    ],
    "fieldIdRange": [
      50,
      127
    ],
    "assigned": false
  },
  "capacity": {
    "definitionRunesAssigned": 6,
    "definitionRunesReserved": 10,
    "definitionFieldsAssigned": 25,
    "definitionFieldsReserved": 23,
    "familyRuneSlots": 47,
    "familyFieldSlots": 78
  }
} as const;
