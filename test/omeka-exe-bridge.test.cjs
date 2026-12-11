'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { createEnvironment, createWindowDouble } = require('./support/dom.cjs');

const SCRIPT = path.join(__dirname, '..', 'asset', 'js', 'omeka-exe-bridge.js');
const PARENT_ORIGIN = 'https://omeka.test';
const EDITOR_ORIGIN = 'https://editor.test';
const flush = () => new Promise((resolve) => setImmediate(resolve));

function spy(implementation) {
    const calls = [];
    const fn = (...args) => {
        calls.push(args);
        return implementation ? implementation(...args) : undefined;
    };
    fn.calls = calls;
    return fn;
}

function makeYjs(overrides = {}) {
    const handlers = Object.create(null);
    const ydoc = {
        on(type, callback) {
            (handlers[type] || (handlers[type] = [])).push(callback);
        },
        emit(type) {
            (handlers[type] || []).slice().forEach((callback) => callback());
        },
    };
    return Object.assign({
        documentManager: { ydoc },
        assetCache: {},
        resourceFetcher: {},
        assetManager: {},
        importFromElpx: async () => {},
    }, overrides);
}

function defaultConfig(overrides = {}) {
    return Object.assign({
        elpUrl: null,
        saveEndpoint: '/exelearning/save?media_id=5',
        csrfToken: 'csrf-123',
        mediaId: 5,
        i18n: {},
    }, overrides);
}

async function boot(options = {}) {
    const parent = createWindowDouble({ location: { origin: PARENT_ORIGIN, pathname: '/admin/media/1' } });
    const env = createEnvironment({
        parentWindow: parent,
        location: { origin: EDITOR_ORIGIN, pathname: '/exelearning/export', href: EDITOR_ORIGIN + '/exelearning/export' },
        readyState: options.readyState || 'complete',
    });
    env.window.__OMEKA_EXE_CONFIG__ = options.config || defaultConfig();
    if (options.embedding !== null) {
        env.window.__EXE_EMBEDDING_CONFIG__ = options.embedding || { trustedOrigins: [PARENT_ORIGIN] };
    }
    env.window.eXeLearning = options.eXeLearning
        || { ready: Promise.resolve(), app: options.app || { project: {} } };
    if (options.sharedExporters) env.window.SharedExporters = options.sharedExporters;
    if (options.yjsModules) env.window.YjsModules = options.yjsModules;
    if (options.html) env.document.body.innerHTML = options.html;
    env.loadScript(SCRIPT);
    await flush();
    return { env, parent, messages: parent.postedMessages, config: env.window.__OMEKA_EXE_CONFIG__ };
}

function fireMessage(env, parent, data, options = {}) {
    env.fire(env.window, 'message', {
        source: options.source || parent,
        origin: options.origin || PARENT_ORIGIN,
        data,
    });
}

function types(messages) {
    return messages.map((entry) => entry.message.type);
}

test('inbound messages are accepted only from window.parent at a trusted origin', async () => {
    const { env, parent, messages } = await boot();
    messages.length = 0;

    fireMessage(env, parent, { type: 'exelearning-request-save' });
    await flush();
    assert.equal(messages[0].message.type, 'exelearning-save-start');

    messages.length = 0;
    fireMessage(env, parent, { type: 'exelearning-request-save' }, { origin: 'https://evil.test' });
    await flush();
    assert.equal(messages.length, 0, 'untrusted origin must be ignored');

    messages.length = 0;
    fireMessage(env, parent, { type: 'exelearning-request-save' }, {
        source: createWindowDouble({ location: { origin: PARENT_ORIGIN, pathname: '/' } }),
    });
    await flush();
    assert.equal(messages.length, 0, 'foreign window must be ignored');
});

test('every outbound message targets the trusted origin, never *', async () => {
    const { messages } = await boot();

    assert.ok(messages.length > 0);
    for (const entry of messages) {
        assert.notEqual(entry.targetOrigin, '*');
        assert.equal(entry.targetOrigin, PARENT_ORIGIN);
    }
});

test('accepts any configured trusted origin but targets the first one', async () => {
    const { env, parent, messages } = await boot({
        embedding: { trustedOrigins: ['https://first.test', 'https://second.test'] },
    });

    assert.equal(messages[0].targetOrigin, 'https://first.test');

    messages.length = 0;
    fireMessage(env, parent, { type: 'exelearning-request-save' }, { origin: 'https://second.test' });
    await flush();

    assert.equal(messages[0].message.type, 'exelearning-save-start');
    assert.equal(messages[0].targetOrigin, 'https://first.test');
});

test('falls back to its own origin when no embedding config exists', async () => {
    const { messages } = await boot({ embedding: null });

    assert.equal(messages[0].targetOrigin, EDITOR_ORIGIN);
});

test('Ctrl+S saves and prevents the browser default', async () => {
    const { env, messages } = await boot();
    messages.length = 0;

    const event = env.fire(env.document, 'keydown', { key: 's', ctrlKey: true });
    await flush();

    assert.equal(event.defaultPrevented, true);
    assert.equal(messages[0].message.type, 'exelearning-save-start');
});

test('Cmd+S saves but a bare s does not', async () => {
    const { env, messages } = await boot();
    messages.length = 0;

    const bare = env.fire(env.document, 'keydown', { key: 's' });
    await flush();
    assert.equal(bare.defaultPrevented, false);
    assert.equal(messages.length, 0);

    const meta = env.fire(env.document, 'keydown', { key: 's', metaKey: true });
    await flush();
    assert.equal(meta.defaultPrevented, true);
    assert.equal(messages[0].message.type, 'exelearning-save-start');
});

test('a top-level bridge posts no protocol messages to itself', async () => {
    const env = createEnvironment({
        location: { origin: EDITOR_ORIGIN, pathname: '/exelearning/export' },
    });
    env.window.__OMEKA_EXE_CONFIG__ = defaultConfig();
    env.window.eXeLearning = { ready: Promise.resolve(), app: { project: {} } };
    env.loadScript(SCRIPT);
    await flush();

    assert.equal(env.window.parent, env.window);
    assert.equal(env.window.postedMessages.length, 0);
});

test('a missing configuration stops the bridge and reports it', () => {
    const env = createEnvironment({ location: { origin: EDITOR_ORIGIN, pathname: '/' } });
    env.loadScript(SCRIPT);

    assert.equal(env.window.omekaExeBridge, undefined);
    assert.ok(env.consoleLogs.error.some((line) => line.includes('Configuration not found')));
});

test('document load is announced and changes are reported once', async () => {
    const yjs = makeYjs();
    const { messages } = await boot({ app: { project: { _yjsBridge: yjs } } });

    assert.ok(types(messages).includes('DOCUMENT_LOADED'));

    messages.length = 0;
    yjs.documentManager.ydoc.emit('update');
    assert.equal(messages[0].message.type, 'DOCUMENT_CHANGED');
    assert.equal(messages[0].targetOrigin, PARENT_ORIGIN);

    messages.length = 0;
    yjs.documentManager.ydoc.emit('update');
    assert.equal(messages.length, 0, 'changes are coalesced');
});

test('polls until the document manager appears', async () => {
    const { env, messages } = await boot({ app: { project: {} } });
    assert.equal(types(messages).includes('DOCUMENT_LOADED'), false);

    env.window.eXeLearning.app.project._yjsBridge = makeYjs();
    env.timers.tick(150);

    assert.ok(types(messages).includes('DOCUMENT_LOADED'));
});

test('export request posts OMEKA_EXPORT_FILE back for the matching requestId', async () => {
    const yjs = makeYjs();
    const quickExport = spy(async () => ({
        success: true,
        data: new Uint8Array([1, 2, 3]),
        filename: 'custom.epub',
    }));
    const { env, parent, messages } = await boot({
        app: { project: { _yjsBridge: yjs } },
        sharedExporters: { quickExport },
    });
    messages.length = 0;

    fireMessage(env, parent, {
        type: 'OMEKA_REQUEST_EXPORT',
        requestId: 'req-1',
        data: { format: 'epub3' },
    });
    await flush();
    await flush();

    const exported = messages.find((entry) => entry.message.type === 'OMEKA_EXPORT_FILE');
    assert.ok(exported, 'expected an export file message');
    assert.equal(exported.message.requestId, 'req-1');
    assert.equal(exported.message.format, 'epub3');
    assert.equal(exported.message.mimeType, 'application/epub+zip');
    assert.equal(exported.message.filename, 'custom.epub');
    assert.equal(exported.message.size, 3);
    assert.equal(exported.message.bytes.byteLength, 3);
    assert.equal(exported.targetOrigin, PARENT_ORIGIN);
    assert.equal(quickExport.calls[0][0], 'epub3');
    assert.equal(quickExport.calls[0][1], yjs.documentManager);
    assert.equal(quickExport.calls[0][2], yjs.assetCache);
    assert.equal(quickExport.calls[0][3], yjs.resourceFetcher);
    assert.equal(quickExport.calls[0][5], yjs.assetManager);
});

test('an export that reports success without data is still an error', async () => {
    const { env, parent, messages } = await boot({
        app: { project: { _yjsBridge: makeYjs() } },
        sharedExporters: { quickExport: async () => ({ success: true }) },
    });
    messages.length = 0;

    fireMessage(env, parent, {
        type: 'OMEKA_REQUEST_EXPORT', requestId: 'req-empty', data: { format: 'pdf' },
    });
    await flush();
    await flush();

    const error = messages.find((entry) => entry.message.type === 'OMEKA_REQUEST_EXPORT_ERROR');
    assert.equal(error.message.error, 'Export failed');
});

test('non-epub exports default to zip and a project.<format> filename', async () => {
    const { env, parent, messages } = await boot({
        app: { project: { _yjsBridge: makeYjs() } },
        sharedExporters: { quickExport: async () => ({ success: true, data: new Uint8Array([1]) }) },
    });
    messages.length = 0;

    fireMessage(env, parent, {
        type: 'OMEKA_REQUEST_EXPORT',
        requestId: 'req-2',
        data: { format: 'pdf' },
    });
    await flush();
    await flush();

    const exported = messages.find((entry) => entry.message.type === 'OMEKA_EXPORT_FILE');
    assert.equal(exported.message.mimeType, 'application/zip');
    assert.equal(exported.message.filename, 'project.pdf');
});

test('export reports a missing format', async () => {
    const { env, parent, messages } = await boot({
        app: { project: { _yjsBridge: makeYjs() } },
        sharedExporters: { quickExport: async () => ({ success: true, data: new Uint8Array([1]) }) },
    });
    messages.length = 0;

    fireMessage(env, parent, { type: 'OMEKA_REQUEST_EXPORT', requestId: 'req-x', data: {} });
    await flush();
    await flush();

    const error = messages.find((entry) => entry.message.type === 'OMEKA_REQUEST_EXPORT_ERROR');
    assert.equal(error.message.requestId, 'req-x');
    assert.equal(error.message.error, 'Missing format');
});

test('export reports a document that is not ready', async () => {
    const { env, parent, messages } = await boot();
    messages.length = 0;

    fireMessage(env, parent, {
        type: 'OMEKA_REQUEST_EXPORT',
        requestId: 'req-x',
        data: { format: 'pdf' },
    });
    await flush();
    await flush();

    const error = messages.find((entry) => entry.message.type === 'OMEKA_REQUEST_EXPORT_ERROR');
    assert.equal(error.message.error, 'Document not ready');
});

test('export reports a missing SharedExporters bundle', async () => {
    const { env, parent, messages } = await boot({ app: { project: { _yjsBridge: makeYjs() } } });
    messages.length = 0;

    fireMessage(env, parent, {
        type: 'OMEKA_REQUEST_EXPORT',
        requestId: 'req-x',
        data: { format: 'pdf' },
    });
    await flush();
    await flush();

    const error = messages.find((entry) => entry.message.type === 'OMEKA_REQUEST_EXPORT_ERROR');
    assert.equal(error.message.error, 'SharedExporters bundle not loaded');
});

test('export reports the exporter error, or a generic one when it throws', async () => {
    const failing = await boot({
        app: { project: { _yjsBridge: makeYjs() } },
        sharedExporters: { quickExport: async () => ({ success: false, error: 'kaput' }) },
    });
    failing.messages.length = 0;
    fireMessage(failing.env, failing.parent, {
        type: 'OMEKA_REQUEST_EXPORT', requestId: 'req-x', data: { format: 'pdf' },
    });
    await flush();
    await flush();
    assert.equal(
        failing.messages.find((entry) => entry.message.type === 'OMEKA_REQUEST_EXPORT_ERROR').message.error,
        'kaput'
    );

    const throwing = await boot({
        app: { project: { _yjsBridge: makeYjs() } },
        sharedExporters: { quickExport: async () => { throw new Error('boom'); } },
    });
    throwing.messages.length = 0;
    fireMessage(throwing.env, throwing.parent, {
        type: 'OMEKA_REQUEST_EXPORT', requestId: 'req-y', data: { format: 'pdf' },
    });
    await flush();
    await flush();
    const error = throwing.messages.find((entry) => entry.message.type === 'OMEKA_REQUEST_EXPORT_ERROR');
    assert.equal(error.message.requestId, 'req-y');
    assert.equal(error.message.error, 'boom');
});

test('a successful save uploads the package and announces completion', async () => {
    const yjs = makeYjs();
    const quickExport = spy(async () => ({ success: true, data: new Uint8Array([9, 9]) }));
    const fetchCalls = [];
    const { env, messages } = await boot({
        app: { project: { _yjsBridge: yjs } },
        sharedExporters: { quickExport },
    });
    env.setFetch((url, options) => {
        fetchCalls.push({ url, options });
        return Promise.resolve({
            json: () => Promise.resolve({ success: true, contentPath: '/files/ext/new/index.html' }),
        });
    });
    messages.length = 0;

    await env.window.omekaExeBridge.save();

    assert.deepEqual(types(messages), ['exelearning-save-start', 'exelearning-save-complete']);
    assert.equal(messages[1].message.mediaId, 5);
    assert.equal(messages[1].message.contentPath, '/files/ext/new/index.html');
    assert.equal(messages[0].targetOrigin, PARENT_ORIGIN);

    assert.equal(fetchCalls.length, 1);
    assert.equal(fetchCalls[0].url, '/exelearning/save?media_id=5');
    assert.equal(fetchCalls[0].options.method, 'POST');
    assert.equal(fetchCalls[0].options.credentials, 'same-origin');
    assert.equal(fetchCalls[0].options.headers['Content-Type'], 'application/octet-stream');
    assert.equal(fetchCalls[0].options.headers['X-CSRF-Token'], 'csrf-123');

    assert.equal(quickExport.calls[0][0], 'elpx');
    assert.equal(quickExport.calls[0][1], yjs.documentManager);
    assert.equal(quickExport.calls[0][2], null);
    assert.equal(quickExport.calls[0][3], yjs.resourceFetcher);
    assert.equal(quickExport.calls[0][5], yjs.assetManager);

    const notification = env.document.getElementById('omeka-exe-notification');
    assert.ok(notification.classList.contains('omeka-exe-notification--success'));
    assert.equal(notification.textContent, 'Saved successfully!');

    env.timers.tick(3000);
    assert.ok(notification.classList.contains('omeka-exe-notification--fade'));
    env.timers.tick(300);
    assert.equal(env.document.getElementById('omeka-exe-notification'), null);
});

test('the CSRF header is omitted when no token is configured', async () => {
    const fetchCalls = [];
    const { env } = await boot({
        config: defaultConfig({ csrfToken: '' }),
        app: { project: { _yjsBridge: makeYjs() } },
        sharedExporters: { quickExport: async () => ({ success: true, data: new Uint8Array([1]) }) },
    });
    env.setFetch((url, options) => {
        fetchCalls.push({ url, options });
        return Promise.resolve({ json: () => Promise.resolve({ success: true, contentPath: '/x' }) });
    });

    await env.window.omekaExeBridge.save();

    assert.equal(fetchCalls[0].options.headers['X-CSRF-Token'], undefined);
});

test('a server-side save failure is announced as an error', async () => {
    const { env, messages } = await boot({
        app: { project: { _yjsBridge: makeYjs() } },
        sharedExporters: { quickExport: async () => ({ success: true, data: new Uint8Array([1]) }) },
    });
    env.setFetch(() => Promise.resolve({
        json: () => Promise.resolve({ success: false, message: 'disk full' }),
    }));
    messages.length = 0;

    await env.window.omekaExeBridge.save();

    assert.deepEqual(types(messages), ['exelearning-save-start', 'exelearning-save-error']);
    assert.equal(messages[1].message.message, 'disk full');
    const notification = env.document.getElementById('omeka-exe-notification');
    assert.ok(notification.classList.contains('omeka-exe-notification--error'));
    assert.equal(notification.textContent, 'Error: disk full');
});

test('an export failure during save is announced as an error', async () => {
    const { env, messages } = await boot({
        app: { project: { _yjsBridge: makeYjs() } },
        sharedExporters: { quickExport: async () => ({ success: false }) },
    });
    messages.length = 0;

    await env.window.omekaExeBridge.save();

    assert.equal(messages[1].message.type, 'exelearning-save-error');
    assert.equal(messages[1].message.message, 'Export failed');
});

test('save without a project bridge reports an error', async () => {
    const { env, messages } = await boot();
    messages.length = 0;

    await env.window.omekaExeBridge.save();

    assert.equal(messages[0].message.type, 'exelearning-save-start');
    assert.equal(messages[1].message.message, 'Project bridge not available');
});

test('save falls back to SharedExporters.createExporter', async () => {
    const yjs = makeYjs();
    const exportSpy = spy(async () => ({ success: true, data: new Uint8Array([2]) }));
    const createExporter = spy(() => ({ export: exportSpy }));
    const { env } = await boot({
        app: { project: { _yjsBridge: yjs } },
        sharedExporters: { createExporter },
    });
    env.setFetch(() => Promise.resolve({
        json: () => Promise.resolve({ success: true, contentPath: '/x' }),
    }));

    await env.window.omekaExeBridge.save();

    assert.equal(createExporter.calls.length, 1);
    assert.equal(createExporter.calls[0][0], 'elpx');
    assert.equal(createExporter.calls[0][1], yjs.documentManager);
    assert.equal(exportSpy.calls.length, 1);
});

test('save reports when no exporter is available', async () => {
    const { env, messages } = await boot({
        app: { project: { _yjsBridge: makeYjs() } },
        sharedExporters: {},
    });
    messages.length = 0;

    await env.window.omekaExeBridge.save();

    assert.equal(messages[1].message.message, 'No exporter available');
});

test('import prefers project.importElpxFile and refreshes properties', async () => {
    const importElpxFile = spy(async () => {});
    const importFromElpxViaYjs = spy(async () => {});
    const refreshAfterDirectImport = spy(async () => {});
    const project = { _yjsBridge: makeYjs(), importElpxFile, importFromElpxViaYjs, refreshAfterDirectImport };
    const fetchCalls = [];
    const { env, config } = await boot({ app: { project } });
    config.elpUrl = 'https://files.test/project.elpx';
    env.setFetch((url, options) => {
        fetchCalls.push({ url, options });
        return Promise.resolve({
            ok: true, status: 200, statusText: 'OK',
            blob: () => Promise.resolve(new Blob(['zip-content'])),
        });
    });

    await env.window.omekaExeBridge.import();

    assert.equal(fetchCalls[0].url, 'https://files.test/project.elpx');
    assert.equal(fetchCalls[0].options.cache, 'no-cache');
    assert.equal(importElpxFile.calls.length, 1);
    assert.equal(importFromElpxViaYjs.calls.length, 0);
    const file = importElpxFile.calls[0][0];
    assert.equal(file.name, 'project.elpx');
    assert.equal(file.type, 'application/zip');
    assert.equal(refreshAfterDirectImport.calls.length, 1);
});

test('import falls back to project.importFromElpxViaYjs', async () => {
    const importFromElpxViaYjs = spy(async () => {});
    const project = { _yjsBridge: makeYjs(), importFromElpxViaYjs };
    const { env, config } = await boot({ app: { project } });
    config.elpUrl = 'https://files.test/project.elpx';
    env.setFetch(() => Promise.resolve({
        ok: true, blob: () => Promise.resolve(new Blob(['zip'])),
    }));

    await env.window.omekaExeBridge.import();

    assert.equal(importFromElpxViaYjs.calls.length, 1);
    assert.equal(importFromElpxViaYjs.calls[0][1].clearExisting, true);
});

test('import falls back to bridge.importFromElpx and strips the query from the filename', async () => {
    const importFromElpx = spy(async () => {});
    const yjs = makeYjs({ importFromElpx });
    const project = { _yjsBridge: yjs };
    const { env, config } = await boot({ app: { project } });
    config.elpUrl = 'https://files.test/project.elpx?token=abc';
    const files = [];
    env.setFetch(() => Promise.resolve({
        ok: true, blob: () => Promise.resolve(new Blob(['zip'])),
    }));
    const originalImport = yjs.importFromElpx;
    yjs.importFromElpx = (...args) => {
        files.push(args[0]);
        return originalImport(...args);
    };

    await env.window.omekaExeBridge.import();

    assert.equal(files.length, 1);
    assert.equal(files[0].name, 'project.elpx');
});

test('import does nothing when no elpUrl is configured', async () => {
    const fetchCalls = [];
    const { env } = await boot();
    env.setFetch((url) => {
        fetchCalls.push(url);
        return Promise.resolve({ ok: true, blob: () => Promise.resolve(new Blob()) });
    });

    await env.window.omekaExeBridge.import();

    assert.equal(fetchCalls.length, 0);
});

test('a failed import shows the error screen and hides it afterwards', async () => {
    const { env, config } = await boot({
        app: { project: { _yjsBridge: makeYjs() } },
        html: '<div id="load-screen-main"><p class="loading-message"></p></div>',
    });
    config.elpUrl = 'https://files.test/project.elpx';
    env.setFetch(() => Promise.resolve({
        ok: false, status: 404, statusText: 'Not Found',
    }));

    await env.window.omekaExeBridge.import();

    const screen = env.document.getElementById('load-screen-main');
    assert.equal(screen.querySelector('.loading-message').textContent, 'Error loading project');
    assert.equal(screen.classList.contains('hide'), false);
    assert.ok(env.consoleLogs.error.some((line) => line.includes('Import failed')));

    env.timers.tick(500);
    assert.equal(screen.classList.contains('hide'), true);
});
