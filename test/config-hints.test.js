const { test } = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const configHints = require("../lib/config-hints");

test("converts JSON Schema properties into editor hints", () => {
	const hints = configHints.hintsFromSchema({
		type: "object",
		properties: {
			mode: {
				oneOf: [{ const: "auto", title: "Automatic" }, { const: "manual" }],
				description: "Update mode",
				default: "auto"
			},
			nested: {
				type: "object",
				properties: { active: { type: ["boolean", "null"], title: "Enable feature" } }
			},
			points: {
				type: "array",
				items: { type: "integer", minimum: 1, maximum: 10 }
			}
		}
	});
	assert.deepStrictEqual(hints.mode, {
		enum: ["auto", "manual"],
		enumLabels: ["Automatic", "manual"],
		help: "Update mode",
		default: "auto"
	});
	assert.deepStrictEqual(hints.nested.properties.active, { help: "Enable feature", type: "boolean" });
	assert.deepStrictEqual(hints.points, {
		type: "array",
		items: { type: "integer", minimum: 1, maximum: 10 }
	});
});

test("resolves local references and allOf compositions", () => {
	const hints = configHints.hintsFromSchema({
		$defs: {
			limitedText: {
				type: "string",
				minLength: 2,
				allOf: [{ maxLength: 10, pattern: "^[a-z]+$" }]
			}
		},
		type: "object",
		properties: {
			name: { $ref: "#/$defs/limitedText", description: "Display name" }
		}
	});
	assert.deepStrictEqual(hints.name, {
		help: "Display name",
		type: "string",
		minLength: 2,
		maxLength: 10,
		pattern: "^[a-z]+$"
	});
});

test("discards invalid hint constraints without dropping valid metadata", () => {
	const hints = configHints.hintsFromSchema({
		type: "object",
		properties: {
			value: { type: "string", description: "Still useful", pattern: "[", minLength: 5, maxLength: 2 }
		}
	});
	assert.deepStrictEqual(hints.value, { help: "Still useful", type: "string" });
});

test("reads schema hints, including nested item properties", async (t) => {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "config-hints-"));
	t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
	fs.writeFileSync(path.join(dir, "config.schema.json"), JSON.stringify({
		properties: {
			mode: { type: "string", oneOf: [{ const: "auto", title: "Automatic" }, { const: "manual" }], description: "Schema help" },
			count: { type: "integer", default: 2 },
			stocks: { type: "array", items: { type: "object", properties: { symbol: { type: "string" } } } }
		}
	}));
	assert.deepStrictEqual(await configHints.readModuleHints(dir), {
		mode: { enum: ["auto", "manual"], enumLabels: ["Automatic", "manual"], help: "Schema help", type: "string" },
		count: { type: "integer", default: 2 },
		stocks: { type: "array", items: { type: "object", properties: { symbol: { type: "string" } } } }
	});
});

test("documents the shortcut option in the module schema", () => {
	const schema = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "config.schema.json"), "utf8"));
	assert.deepStrictEqual(configHints.hintsFromSchema(schema).shortcut, {
		type: "string",
		default: "/settings",
		help: "Path that redirects to the editor. Set to an empty string to disable; /config is reserved."
	});
});

test("reads deprecated config-editor.json when schema is absent", async (t) => {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "config-hints-legacy-"));
	t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
	fs.writeFileSync(path.join(dir, "config-editor.json"), JSON.stringify({ mode: { enum: ["legacy"] } }));
	assert.deepStrictEqual(await configHints.readModuleHints(dir), { mode: { enum: ["legacy"] } });
});

test("reports invalid legacy hint roots", async (t) => {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "config-hints-legacy-invalid-"));
	t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
	fs.writeFileSync(path.join(dir, "config-editor.json"), JSON.stringify(["not", "an", "object"]));
	await assert.rejects(configHints.readModuleHints(dir), /config-editor\.json must contain an object/);
});

test("prefers schema when both schema formats exist", async (t) => {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "config-hints-precedence-"));
	t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
	fs.writeFileSync(path.join(dir, "config.schema.json"), JSON.stringify({
		type: "object",
		properties: { mode: { type: "string", enum: ["schema"] } }
	}));
	fs.writeFileSync(path.join(dir, "config-editor.json"), JSON.stringify({ mode: { enum: ["legacy"] } }));
	assert.deepStrictEqual(await configHints.readModuleHints(dir), { mode: { type: "string", enum: ["schema"] } });
});

test("reports malformed configuration hint files with their filename", async (t) => {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "config-hints-invalid-"));
	t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
	fs.writeFileSync(path.join(dir, "config.schema.json"), "{ invalid");
	await assert.rejects(
		configHints.readModuleHints(dir),
		(error) => error.message.startsWith("Cannot read config.schema.json:")
	);
});
