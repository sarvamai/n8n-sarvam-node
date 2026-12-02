// Unit tests for the built node (run `npm run build` first; `npm test` does both).
// Uses Node's built-in test runner so the package keeps zero extra dependencies.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const { Sarvam } = require(path.join(__dirname, '..', 'dist', 'nodes', 'Sarvam', 'Sarvam.node.js'));

const node = new Sarvam();

function context(params, { response = { id: 'chatcmpl-1', choices: [] }, error, continueOnFail = false } = {}) {
	const calls = [];
	return {
		calls,
		getInputData: () => [{ json: {} }],
		getNodeParameter: (name, _i, fallback) => (name in params ? params[name] : fallback),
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
		assert.deepEqual(options.body, { model, messages: [{ role: 'user', content: 'Namaste' }] });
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
	});
});

test('model default reasoning sends no reasoning_effort', async () => {
	const { ctx } = await run(chat('deepseekv4.1-flash-1017', { reasoning_effort: '' }));
	assert.ok(!('reasoning_effort' in ctx.calls[0].options.body));
});

const disabled = [
	['sarvam-105b', 'none'],
	['deepseekv4.1-flash-1017', 'none'],
	['deepseekv4.1-flash-1017-interactive', 'none'],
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
	['deepseekv4.1-flash-1017', 'medium', /doesn't accept reasoning effort "medium"/],
	['deepseekv4.1-flash-1017-interactive', 'medium', /doesn't accept reasoning effort "medium"/],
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

test('continue on fail returns the error as item data', async () => {
	const error = Object.assign(new Error('Request failed'), { statusCode: 429, body: {} });
	const { output } = await run(chat('glm5.3'), { error, continueOnFail: true });
	assert.deepEqual(output, [[{ json: { error: 'Rate limit exceeded. Please wait and try again.' }, pairedItem: { item: 0 } }]]);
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
