import {expect, test} from "vitest";
import {tryCreateRuneSet} from "runetree";
import {createRuneSetJD, USER_FIELD_TYPES} from "../src/authoring/index.js";
import {runeSetTypeScript} from "../src/codegen/index.js";
import {convertJsonSchemaToRuneSet} from "../src/conversion/json-schema/index.js";
test("v7 authoring and codegen preserve a string field", () => {
 const input = createRuneSetJD("v7_schema");
 input.fields = [{id: 2, key: "eventId", type: "uuid-v7"}];
 input.runes = [{id: 1, name: "entry", fields: [2]}];
 const built = tryCreateRuneSet(input); if (!built.ok) throw built.error;
 expect(USER_FIELD_TYPES).toContain("uuid-v7");
 expect(built.value.toRTJ().fields[0]?.type).toBe("uuid-v7");
 expect(runeSetTypeScript(built.value)).toContain("eventId?: string;");
});
test("restricted UUID import reports unsupported rather than widening", async () => {
 for (const schema of [{type: "string", format: "uuid-v7"},
  {type: "string", format: "uuid", minLength: 36, maxLength: 36,
   pattern: "^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-7[0-9a-fA-F]{3}-[89aAbB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$"}]) {
  await expect(convertJsonSchemaToRuneSet({type: "object", properties: {eventId: schema}})).rejects.toMatchObject({code: "UNSUPPORTED"});
 }
});
