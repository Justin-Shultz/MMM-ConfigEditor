const fsp = require("node:fs/promises");
const path = require("node:path");

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

function choicesFromSchema (schema) {
	if (Array.isArray(schema.enum)) return schema.enum.map((value) => ({ value }));
	if (Object.hasOwn(schema, "const")) return [{ value: schema.const, label: schema.title || schema.description }];
	for (const keyword of ["oneOf", "anyOf"]) {
		if (Array.isArray(schema[keyword]) && schema[keyword].length > 0 && schema[keyword].every((item) => isObject(item) && Object.hasOwn(item, "const"))) {
			return schema[keyword].map((item) => ({ value: item.const, label: item.title || item.description }));
		}
	}
	return null;
}

function resolvePointer (root, reference) {
	if (typeof reference !== "string" || !reference.startsWith("#/")) return null;
	const parts = reference.slice(2).split("/").map((part) => part.replaceAll("~1", "/").replaceAll("~0", "~"));
	return parts.reduce((value, part) => isObject(value) && Object.hasOwn(value, part) ? value[part] : null, root);
}

function resolveSchema (root, schema, seen = new Set()) {
	if (!isObject(schema)) return {};
	const resolved = { ...schema };
	if (resolved.$ref) {
		const target = resolvePointer(root, resolved.$ref);
		if (isObject(target) && !seen.has(target)) {
			const nextSeen = new Set(seen);
			nextSeen.add(target);
			const base = resolveSchema(root, target, nextSeen);
			delete resolved.$ref;
			return resolveAllOf(root, { ...base, ...resolved, properties: { ...base.properties, ...resolved.properties } }, nextSeen);
		}
		delete resolved.$ref;
	}
	return resolveAllOf(root, resolved, seen);
}

function resolveAllOf (root, schema, seen) {
	if (!Array.isArray(schema.allOf)) return schema;
	const merged = { ...schema };
	const ownProperties = { ...merged.properties };
	delete merged.allOf;
	for (const branch of schema.allOf) {
		const resolved = resolveSchema(root, branch, new Set(seen));
		const properties = merged.properties;
		Object.assign(merged, resolved);
		merged.properties = { ...ownProperties, ...properties, ...resolved.properties };
	}
	return merged;
}

function hintFromProperty (root, property) {
	if (!isObject(property)) return {};
	property = resolveSchema(root, property);
	const hint = {};
	const choices = choicesFromSchema(property);
	if (choices) {
		hint.enum = choices.map((choice) => choice.value);
		if (choices.some((choice) => choice.label)) hint.enumLabels = choices.map((choice) => choice.label || String(choice.value));
	}
	if (typeof property.description === "string") hint.help = property.description;
	else if (typeof property.title === "string") hint.help = property.title;
	const types = Array.isArray(property.type) ? property.type.filter((type) => type !== "null") : [property.type];
	if (types.length === 1 && typeof types[0] === "string") hint.type = types[0];
	if (Object.hasOwn(property, "default")) hint.default = property.default;
	for (const keyword of ["minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum", "multipleOf", "minLength", "maxLength"]) {
		if (typeof property[keyword] === "number") hint[keyword] = property[keyword];
	}
	if (hint.minimum > hint.maximum || hint.minLength > hint.maxLength || hint.multipleOf <= 0) {
		delete hint.minimum;
		delete hint.maximum;
		delete hint.multipleOf;
		delete hint.minLength;
		delete hint.maxLength;
	}
	if (Object.hasOwn(property, "pattern")) {
		try {
			// JSON Schema's pattern syntax is interpreted as an ECMA-262 regular expression.
			new RegExp(property.pattern);
			hint.pattern = property.pattern;
		} catch {
			// Ignore invalid UI hints while preserving other schema information.
		}
	}
	const properties = hintsFromProperties(root, property.properties);
	if (Object.keys(properties).length > 0) hint.properties = properties;
	if (isObject(property.items)) hint.items = hintFromProperty(root, property.items);
	return hint;
}

function hintsFromProperties (root, properties) {
	if (!isObject(properties)) return {};
	return Object.fromEntries(Object.entries(properties).map(([key, property]) => [key, hintFromProperty(root, property)]));
}

function hintsFromSchema (schema) {
	if (!isObject(schema) || !isObject(schema.properties)) return {};
	const resolved = resolveSchema(schema, schema);
	return hintsFromProperties(schema, resolved.properties);
}

async function readOptionalJson (file) {
	try {
		return JSON.parse(await fsp.readFile(file, "utf8"));
	} catch (error) {
		if (error.code === "ENOENT") return undefined;
		throw new Error(`Cannot read ${path.basename(file)}: ${error.message}`, { cause: error });
	}
}

async function readModuleHints (moduleDir) {
	const schema = await readOptionalJson(path.join(moduleDir, "config.schema.json"));
	if (schema !== undefined) return hintsFromSchema(schema);
	const legacy = await readOptionalJson(path.join(moduleDir, "config-editor.json"));
	if (legacy === undefined) return null;
	if (!isObject(legacy)) throw new Error("config-editor.json must contain an object.");
	return legacy;
}

module.exports = { hintsFromSchema, readModuleHints };
