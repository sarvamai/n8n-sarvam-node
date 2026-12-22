// Unit tests for the built node (run `npm run build` first; `npm test` does both).
// Uses Node's built-in test runner so the package keeps zero extra dependencies.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const { Sarvam } = require(path.join(__dirname, '..', 'dist', 'nodes', 'Sarvam', 'Sarvam.node.js'));

const node = new Sarvam();

function context(params, { response = { id: 'chatcmpl-1', choices: [] }, error, continueOnFail = false, items = 1, perItem = {} } = {}) {
	const calls = [];
	return {
		calls,
		getInputData: () => Array.from({ length: items }, () => ({ json: {} })),
		// perItem[i] overrides parameters for item i, like an expression that differs per item.
		getNodeParameter: (name, i, fallback) => {
			const p = { ...params, ...(perItem[i] ?? {}) };
			return name in p ? p[name] : fallback;
		},
		getNode: () => ({ name: 'Sarvam AI', type: 'n8n-nodes-sarvam.sarvam', typeVersion: 1, parameters: {} }),
		continueOnFail: () => continueOnFail,
		helpers: {
			httpRequestWithAuthentication: async (credentialType, options) => {
				calls.push({ credentialType, options });
				if (error) throw error;
				return response;
			},
			assertBinaryData: () => ({ fileName: 'clip.wav', mimeType: 'audio/wav' }),
			getBinaryDataBuffer: async () => Buffer.from('RIFF'),
			prepareBinaryData: async (buffer, fileName, mimeType) => ({ data: buffer.toString('base64'), fileName, mimeType }),
		},
	};
}

function chat(model, chatOptions = {}, extra = {}) {
	return { resource: 'chat', operation: 'complete', chatModel: model, userMessage: 'Namaste', chatOptions, ...extra };
}

async function run(params, opts) {
	const ctx = context(params, opts);
	const output = await node.execute.call(ctx);
	return { ctx, output };
}

const property = (name) => node.description.properties.find((p) => p.name === name);

test('chat model list offers every serverless /v2 model', () => {
	const values = property('chatModel').options.map((o) => o.value);
	assert.deepEqual(values, [
		'sarvam-105b',
		'sarvam-105b-conversations',
		'glm5.3',
		'glm5.3-flash',
		'gemma4',
		'deepseekv4.1-flash-1017',
		'deepseekv4.1-flash-1017-interactive',
		'deepseekv4.1-flash-1214',
		'qwen38-27b',
	]);
	assert.equal(property('chatModel').default, 'sarvam-105b');
});

test('wiki grounding is no longer offered', () => {
	const names = property('chatOptions').options.map((o) => o.name);
	assert.ok(!names.includes('wiki_grounding'));
	assert.ok(names.includes('reasoning_effort'));
});

for (const model of property('chatModel').options.map((o) => o.value)) {
	test(`${model} posts to /v2/chat/completions with the Sarvam credential`, async () => {
		const { ctx, output } = await run(chat(model));
		assert.equal(ctx.calls.length, 1);
		const { credentialType, options } = ctx.calls[0];
		assert.equal(credentialType, 'sarvamApi');
		assert.equal(options.method, 'POST');
		assert.equal(options.url, 'https://api.sarvam.ai/v2/chat/completions');
		assert.equal(options.json, true);
		const expected = { model, messages: [{ role: 'user', content: 'Namaste' }] };
		if (model === 'glm5.3') Object.assign(expected, { max_tokens: 16384, reasoning_effort: 'high' });
		assert.deepEqual(options.body, expected);
		assert.deepEqual(output, [[{ json: { id: 'chatcmpl-1', choices: [] }, pairedItem: { item: 0 } }]]);
	});
}

test('system message and sampling options are passed through', async () => {
	const { ctx } = await run(
		chat('glm5.3', { temperature: 0.4, top_p: 0.9, max_tokens: 8000, frequency_penalty: 0.5, presence_penalty: -0.5, seed: 7 }, { systemMessage: 'Reply in Hindi.' }),
	);
	assert.deepEqual(ctx.calls[0].options.body, {
		model: 'glm5.3',
		messages: [
			{ role: 'system', content: 'Reply in Hindi.' },
			{ role: 'user', content: 'Namaste' },
		],
		temperature: 0.4,
		top_p: 0.9,
		max_tokens: 8000,
		frequency_penalty: 0.5,
		presence_penalty: -0.5,
		seed: 7,
		reasoning_effort: 'high',
	});
});

test('seed 0 is sent, not dropped', async () => {
	const { ctx } = await run(chat('glm5.3', { seed: 0 }));
	assert.equal(ctx.calls[0].options.body.seed, 0);
});

test('no seed option sends no seed', async () => {
	const { ctx } = await run(chat('glm5.3', {}));
	assert.ok(!('seed' in ctx.calls[0].options.body));
});

test('model default reasoning sends no reasoning_effort', async () => {
	const { ctx } = await run(chat('deepseekv4.1-flash-1017', { reasoning_effort: '' }));
	assert.ok(!('reasoning_effort' in ctx.calls[0].options.body));
});

const disabled = [
	['sarvam-105b', 'none'],
	['deepseekv4.1-flash-1017', 'none'],
	['deepseekv4.1-flash-1017-interactive', 'none'],
	['deepseekv4.1-flash-1214', 'none'],
	['qwen38-27b', 'none'],
];
for (const [model, expected] of disabled) {
	test(`disabling reasoning on ${model} sends ${JSON.stringify(expected)}`, async () => {
		const { ctx } = await run(chat(model, { reasoning_effort: 'none' }));
		assert.ok('reasoning_effort' in ctx.calls[0].options.body);
		assert.equal(ctx.calls[0].options.body.reasoning_effort, expected);
	});
}

test('disabling reasoning on gemma4 leaves the field out (it does not reason by default)', async () => {
	const { ctx } = await run(chat('gemma4', { reasoning_effort: 'none' }));
	assert.ok(!('reasoning_effort' in ctx.calls[0].options.body));
});

test('sarvam-105b-conversations never sends reasoning_effort', async () => {
	for (const effort of ['none', 'low', 'high']) {
		const { ctx } = await run(chat('sarvam-105b-conversations', { reasoning_effort: effort }));
		assert.ok(!('reasoning_effort' in ctx.calls[0].options.body), effort);
	}
});

test('glm5.3 sends max_tokens 16384 and reasoning_effort high when both are left empty', async () => {
	const { ctx } = await run(chat('glm5.3'));
	assert.equal(ctx.calls[0].options.body.max_tokens, 16384);
	assert.equal(ctx.calls[0].options.body.reasoning_effort, 'high');
});

test('glm5.3 with Max picked and Max Tokens empty sends max and 16384', async () => {
	const { ctx } = await run(chat('glm5.3', { reasoning_effort: 'max' }));
	assert.equal(ctx.calls[0].options.body.reasoning_effort, 'max');
	assert.equal(ctx.calls[0].options.body.max_tokens, 16384);
});

test('Max Tokens is pre-filled with 16384 when the option is added', () => {
	const options = node.description.properties.find((p) => p.name === 'chatOptions').options;
	assert.equal(options.find((o) => o.name === 'max_tokens').default, 16384);
});

for (const model of ['sarvam-105b', 'glm5.3-flash', 'gemma4', 'deepseekv4.1-flash-1214', 'qwen38-27b', 'some-new-model']) {
	test(`${model} sends no reasoning_effort when Reasoning Effort is Auto`, async () => {
		const { ctx } = await run(chat(model));
		assert.ok(!('reasoning_effort' in ctx.calls[0].options.body));
	});
}

test('glm5.3 sends the Max Tokens the user set', async () => {
	const { ctx } = await run(chat('glm5.3', { max_tokens: 1000 }));
	assert.equal(ctx.calls[0].options.body.max_tokens, 1000);
});

for (const model of ['sarvam-105b', 'sarvam-105b-conversations', 'glm5.3-flash', 'gemma4', 'deepseekv4.1-flash-1214', 'qwen38-27b', 'some-new-model']) {
	test(`${model} sends no max_tokens when Max Tokens is not set`, async () => {
		const { ctx } = await run(chat(model));
		assert.ok(!('max_tokens' in ctx.calls[0].options.body));
	});
}

const accepted = [
	['sarvam-105b', 'low'],
	['sarvam-105b', 'medium'],
	['sarvam-105b', 'high'],
	['glm5.3', 'low'],
	['glm5.3-flash', 'max'],
	['gemma4', 'high'],
	['gemma4', 'max'],
	['deepseekv4.1-flash-1017', 'low'],
	['deepseekv4.1-flash-1017-interactive', 'max'],
	['deepseekv4.1-flash-1214', 'high'],
	['deepseekv4.1-flash-1017', 'medium'],
	['deepseekv4.1-flash-1017-interactive', 'medium'],
	['deepseekv4.1-flash-1214', 'medium'],
	['qwen38-27b', 'low'],
	['qwen38-27b', 'medium'],
	['qwen38-27b', 'high'],
	['qwen38-27b', 'max'],
];
for (const [model, effort] of accepted) {
	test(`${model} accepts reasoning_effort ${effort}`, async () => {
		const { ctx } = await run(chat(model, { reasoning_effort: effort }));
		assert.equal(ctx.calls[0].options.body.reasoning_effort, effort);
	});
}

const rejected = [
	['glm5.3', 'none', /can't turn reasoning off/],
	['glm5.3-flash', 'none', /can't turn reasoning off/],
	['glm5.3', 'medium', /doesn't accept reasoning effort "medium"/],
	['sarvam-105b', 'max', /doesn't accept reasoning effort "max"/],
	['gemma4', 'medium', /doesn't accept reasoning effort "medium"/],
];
for (const [model, effort, message] of rejected) {
	test(`${model} rejects reasoning_effort ${effort} before calling the API`, async () => {
		const ctx = context(chat(model, { reasoning_effort: effort }));
		await assert.rejects(node.execute.call(ctx), message);
		assert.equal(ctx.calls.length, 0);
	});
}

test('a Wiki Grounding value saved by 0.2.x is not sent to /v2', async () => {
	const { ctx } = await run(chat('sarvam-105b', { wiki_grounding: true }));
	assert.ok(!('wiki_grounding' in ctx.calls[0].options.body));
	assert.equal(ctx.calls[0].options.url, 'https://api.sarvam.ai/v2/chat/completions');
});

test('a model id set by expression is passed through unchecked', async () => {
	const { ctx } = await run(chat('deepseekv4-pro', { reasoning_effort: 'none' }));
	assert.equal(ctx.calls[0].options.body.model, 'deepseekv4-pro');
	assert.equal(ctx.calls[0].options.body.reasoning_effort, 'none');
});

const errors = [
	[403, { error: { message: 'invalid_api_key_error' } }, /Invalid or expired API key/],
	[404, { error: { message: 'Model GLM5.3 not found' } }, /Not found: Model GLM5.3 not found\. Check the model ID/],
	[429, {}, /Rate limit exceeded/],
	[503, {}, /server error \(503\)/],
];
for (const [statusCode, body, message] of errors) {
	test(`HTTP ${statusCode} becomes a readable node error`, async () => {
		const ctx = context(chat('glm5.3'), { error: Object.assign(new Error('Request failed'), { statusCode, body }) });
		await assert.rejects(node.execute.call(ctx), message);
	});
}

// Shape captured from n8n 2.49.6 calling the live API with an invalid key.
function n8nApiError(httpCode, data, description) {
	return Object.assign(new Error('Request failed with status code ' + httpCode), {
		name: 'NodeApiError',
		httpCode: String(httpCode),
		description,
		context: { data },
	});
}

const realErrors = [
	[403, { error: { message: 'Invalid or missing authentication credentials', code: 'invalid_api_key_error' } }, /Invalid or expired API key/],
	[402, { error: { message: 'insufficient_quota' } }, /Insufficient API credits/],
	[404, { error: { message: 'Model glm5.4 not found', code: 'not_found_error' } }, /Not found: Model glm5\.4 not found/],
	[400, { error: { message: "'n' must be at most 1." } }, /^'n' must be at most 1\.$/],
];
for (const [httpCode, data, message] of realErrors) {
	test(`n8n NodeApiError with httpCode ${httpCode} becomes a readable node error`, async () => {
		const ctx = context(chat('glm5.3'), { error: n8nApiError(httpCode, data, data.error.message) });
		await assert.rejects(node.execute.call(ctx), (err) => message.test(err.message));
	});
}

// FastAPI-style validation errors put a list of objects in `detail`.
test('a 422 with a list in detail shows the details, not [object Object]', async () => {
	const detail = [{ loc: ['body', 'messages'], msg: 'Field required', type: 'missing' }];
	const ctx = context(chat('glm5.3'), { error: n8nApiError(422, { detail }, null) });
	await assert.rejects(node.execute.call(ctx), (err) => {
		assert.doesNotMatch(err.message, /\[object Object\]/);
		assert.match(err.message, /^Invalid request: .*Field required/);
		return true;
	});
});

test('continue on fail returns the error as item data', async () => {
	const error = Object.assign(new Error('Request failed'), { statusCode: 429, body: {} });
	const { output } = await run(chat('glm5.3'), { error, continueOnFail: true });
	assert.deepEqual(output, [[{ json: { error: 'Rate limit exceeded. Please wait and try again.' }, pairedItem: { item: 0 } }]]);
});

// n8n uses context.itemIndex to show which input item failed.
test('a validation error on item 2 reports itemIndex 1', async () => {
	const ctx = context(chat('sarvam-105b'), { items: 3, perItem: { 1: { chatOptions: { reasoning_effort: 'max' } } } });
	await assert.rejects(node.execute.call(ctx), (err) => {
		assert.equal(err.name, 'NodeOperationError');
		assert.match(err.message, /doesn't accept reasoning effort "max"/);
		assert.equal(err.context.itemIndex, 1);
		return true;
	});
	assert.equal(ctx.calls.length, 1, 'item 0 was sent, item 1 stopped before the API');
});

test('an API error on item 3 reports itemIndex 2', async () => {
	let n = 0;
	const ctx = context(chat('glm5.3'), { items: 3 });
	ctx.helpers.httpRequestWithAuthentication = async () => {
		if (n++ === 2) throw n8nApiError(429, {}, 'Too many requests');
		return { id: 'ok', choices: [] };
	};
	await assert.rejects(node.execute.call(ctx), (err) => {
		assert.match(err.message, /Rate limit exceeded/);
		assert.equal(err.context.itemIndex, 2);
		return true;
	});
});

test('a plain error (not a NodeOperationError) is wrapped with its itemIndex', async () => {
	const ctx = context(chat('glm5.3'), { items: 2 });
	ctx.getNodeParameter = (name, i, fallback) => {
		if (i === 1 && name === 'userMessage') throw new Error('boom');
		return name in chat('glm5.3') ? chat('glm5.3')[name] : fallback;
	};
	await assert.rejects(node.execute.call(ctx), (err) => {
		assert.equal(err.name, 'NodeOperationError');
		assert.equal(err.context.itemIndex, 1);
		return true;
	});
});

test('continue on fail keeps going and pairs each error with its item', async () => {
	const { ctx, output } = await run(chat('sarvam-105b'), {
		items: 3,
		continueOnFail: true,
		perItem: { 1: { chatOptions: { reasoning_effort: 'max' } } },
	});
	assert.equal(ctx.calls.length, 2);
	assert.deepEqual(output[0].map((o) => o.pairedItem.item), [0, 1, 2]);
	assert.match(output[0][1].json.error, /doesn't accept reasoning effort "max"/);
});

// Speech paths are unchanged by the /v2 move; keep them pinned.
test('text to speech still posts to /text-to-speech and returns audio as binary', async () => {
	const { ctx, output } = await run(
		{ resource: 'speech', operation: 'textToSpeech', ttsModel: 'bulbul:v4-flash', text: 'Namaste', ttsTargetLanguage: 'hi-IN', ttsSpeakerV4: 'shubh_enhi_ads', textToSpeechOptions: {} },
		{ response: { request_id: 'r1', audios: [Buffer.from('audio').toString('base64')] } },
	);
	assert.equal(ctx.calls[0].options.url, 'https://api.sarvam.ai/text-to-speech');
	assert.deepEqual(ctx.calls[0].options.body, { model: 'bulbul:v4-flash', text: 'Namaste', language_code: 'hi-IN', speaker: 'shubh_enhi_ads' });
	assert.equal(output[0][0].binary.data.mimeType, 'audio/wav');
	assert.deepEqual(output[0][0].json, { request_id: 'r1' });
});

test('speech to text still posts multipart to /speech-to-text', async () => {
	const { ctx } = await run({ resource: 'speech', operation: 'speechToText', binaryPropertyName: 'data', sttMode: 'transcribe', sttModel: 'saaras:v4', speechToTextOptions: {} });
	const { options } = ctx.calls[0];
	assert.equal(options.url, 'https://api.sarvam.ai/speech-to-text');
	assert.match(options.headers['Content-Type'], /^multipart\/form-data; boundary=/);
	const form = options.body.toString();
	assert.match(form, /name="model"\r\n\r\nsaaras:v4/);
	assert.match(form, /name="mode"\r\n\r\ntranscribe/);
});

test('icon has separate light and dark files that ship in dist', () => {
	const fs = require('node:fs');
	const { light, dark } = node.description.icon;
	assert.notEqual(light, dark);
	for (const file of [light, dark]) {
		assert.ok(fs.existsSync(path.join(__dirname, '..', 'dist', 'nodes', 'Sarvam', file.replace('file:', ''))), file);
	}
});

test('text to speech offers Bulbul V4 Flash (default) and V3', () => {
	const model = property('ttsModel');
	assert.equal(model.default, 'bulbul:v4-flash');
	assert.deepEqual(model.options.map((o) => o.value), ['bulbul:v4-flash', 'bulbul:v3']);
	assert.ok(model.options.every((o) => !/ends/i.test(o.name)), 'no stale end-of-life label');
});
