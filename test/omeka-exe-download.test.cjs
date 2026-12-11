'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { createEnvironment } = require('./support/dom.cjs');

const SCRIPT = path.join(__dirname, '..', 'asset', 'js', 'omeka-exe-download.js');
const ORIGIN = 'https://omeka.test';
const flush = () => new Promise((resolve) => setImmediate(resolve));

const CONTAINER = '<div class="exelearning-download" data-media-id="5" data-slug="lesson"'
    + ' data-elp-url="/files/original.elpx">'
    + '<button class="exelearning-download__toggle" aria-expanded="false">Download</button>'
    + '<div class="exelearning-download__menu" hidden>'
    + '<a class="exelearning-download__item" data-format="elpx" data-suffix=".elpx">eXeLearning</a>'
    + '<a class="exelearning-download__item" data-format="pdf" data-suffix=".pdf">PDF</a>'
    + '<a class="exelearning-download__item" data-format="epub3" data-suffix=".epub">EPUB</a>'
    + '</div></div>';

function setup(options = {}) {
    const pathname = options.pathname || '/admin/item/1';
    const env = createEnvironment({
        location: { origin: ORIGIN, pathname, href: ORIGIN + pathname },
    });
    env.document.body.innerHTML = options.html === undefined ? CONTAINER : options.html;
    if (options.fetch) env.setFetch(options.fetch);
    if (options.beforeLoad) options.beforeLoad(env);
    env.loadScript(SCRIPT);
    return env;
}

function format(env, name) {
    return env.document.querySelector('[data-format="' + name + '"]');
}

function blobResponse(content = 'content') {
    return Promise.resolve({ ok: true, status: 200, blob: () => Promise.resolve(new Blob([content])) });
}

for (const [pathname, expectedBase] of [
    ['/admin/item/1', ORIGIN],
    ['/s/admin/page', ORIGIN],
    ['/omeka/admin/item/1', ORIGIN + '/omeka'],
    ['/omeka/s/admin/page', ORIGIN + '/omeka'],
    ['/api/items/1', ORIGIN],
    ['/foo/bar', ORIGIN],
    ['/foo/admin/bar', ORIGIN + '/foo'],
]) {
    test('resolves the base path for ' + pathname, () => {
        const env = setup({ pathname });

        env.fire(format(env, 'pdf'), 'click');

        const iframe = env.document.querySelector('iframe');
        assert.equal(iframe.src, expectedBase + '/exelearning/export?media_id=5');
    });
}

test('.elpx downloads the original media URL through fetch and a blob link', async () => {
    const calls = [];
    const env = setup({
        fetch: (url, options) => {
            calls.push({ url, options });
            return blobResponse();
        },
    });

    env.fire(format(env, 'elpx'), 'click');
    await flush();

    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, '/files/original.elpx');
    assert.equal(calls[0].options.credentials, 'same-origin');
    assert.equal(env.createdObjectUrls.length, 1);
    assert.equal(env.document._clicks.at(-1).download, 'lesson.elpx');

    env.timers.tick(1000);
    assert.equal(env.revokedObjectUrls.length, 1);
});

test('.elpx falls back to the media slug when data-slug is missing', async () => {
    const env = setup({
        html: '<div class="exelearning-download" data-media-id="5" data-elp-url="/files/original.elpx">'
            + '<a data-format="elpx" data-suffix=".elpx">elpx</a></div>',
        fetch: () => blobResponse(),
    });

    env.fire(format(env, 'elpx'), 'click');
    await flush();

    assert.equal(env.document._clicks.at(-1).download, 'media-5.elpx');
});

test('.elpx falls back to a direct link when fetch fails', async () => {
    const env = setup({ fetch: () => Promise.reject(new Error('offline')) });

    env.fire(format(env, 'elpx'), 'click');
    await flush();

    const link = env.document._clicks.at(-1);
    assert.equal(link.href, '/files/original.elpx');
    assert.equal(link.download, 'lesson.elpx');
    assert.equal(env.createdObjectUrls.length, 0);
});

test('.elpx falls back to a direct link when the response is not ok', async () => {
    const env = setup({
        fetch: () => Promise.resolve({ ok: false, status: 404, blob: () => Promise.resolve(new Blob()) }),
    });

    env.fire(format(env, 'elpx'), 'click');
    await flush();

    assert.equal(env.document._clicks.at(-1).href, '/files/original.elpx');
});

test('.elpx uses a direct link when window.fetch is unavailable', () => {
    const env = setup();

    env.fire(format(env, 'elpx'), 'click');

    assert.equal(env.document._clicks.at(-1).href, '/files/original.elpx');
});

test('.elpx does nothing when the container has no data-elp-url', async () => {
    const env = setup({
        html: '<div class="exelearning-download" data-media-id="5">'
            + '<a data-format="elpx" data-suffix=".elpx">elpx</a></div>',
        fetch: () => blobResponse(),
    });

    env.fire(format(env, 'elpx'), 'click');
    await flush();

    assert.equal(env.document._clicks.length, 0);
});

test('an early DOCUMENT_LOADED does not trigger the export request (regression)', async () => {
    const env = setup();
    env.fire(format(env, 'pdf'), 'click');
    const iframe = env.document.querySelector('iframe');
    const frameWindow = iframe.contentWindow;

    env.fire(env.window, 'message', { source: frameWindow, data: { type: 'DOCUMENT_LOADED' } });
    await flush();

    assert.equal(frameWindow.postedMessages.length, 0, 'export must wait for bridge-ready');

    env.fire(env.window, 'message', { source: frameWindow, data: { type: 'exelearning-bridge-ready' } });
    await flush();

    assert.equal(frameWindow.postedMessages.length, 1);
    const sent = frameWindow.postedMessages[0];
    assert.equal(sent.message.type, 'OMEKA_REQUEST_EXPORT');
    assert.equal(sent.message.data.format, 'pdf');
    assert.equal(sent.message.requestId, 'exe-1');
    assert.equal(sent.targetOrigin, ORIGIN);
});

test('ignores bridge messages coming from another window', async () => {
    const env = setup();
    env.fire(format(env, 'pdf'), 'click');
    const iframe = env.document.querySelector('iframe');

    env.fire(env.window, 'message', {
        source: env.window,
        data: { type: 'exelearning-bridge-ready' },
    });
    await flush();

    assert.equal(iframe.contentWindow.postedMessages.length, 0);
});

test('an export file response resolves the matching pending request', async () => {
    const env = setup();
    env.fire(format(env, 'pdf'), 'click');
    const frameWindow = env.document.querySelector('iframe').contentWindow;
    env.fire(env.window, 'message', { source: frameWindow, data: { type: 'exelearning-bridge-ready' } });
    await flush();

    const bytes = new Uint8Array([1, 2, 3, 4]).buffer;
    env.fire(env.window, 'message', {
        source: frameWindow,
        data: {
            type: 'OMEKA_EXPORT_FILE',
            requestId: 'exe-1',
            bytes,
            filename: 'lesson.pdf',
            mimeType: 'application/pdf',
        },
    });
    await flush();

    assert.equal(env.document._clicks.at(-1).download, 'lesson.pdf');
    assert.equal(env.createdObjectUrls.length, 1);
    assert.equal(env.createdObjectUrls[0].blob.type, 'application/pdf');
});

test('an export error response rejects the matching pending request', async () => {
    const env = setup();
    env.fire(format(env, 'pdf'), 'click');
    const frameWindow = env.document.querySelector('iframe').contentWindow;
    env.fire(env.window, 'message', { source: frameWindow, data: { type: 'exelearning-bridge-ready' } });
    await flush();

    env.fire(env.window, 'message', {
        source: frameWindow,
        data: { type: 'OMEKA_REQUEST_EXPORT_ERROR', requestId: 'exe-1', error: 'boom' },
    });
    await flush();

    assert.equal(
        env.document.querySelector('.exelearning-download__status').textContent,
        'Download failed. Please try again.'
    );
    assert.ok(env.consoleLogs.error.length > 0);

    env.timers.tick(4000);
    assert.equal(env.document.querySelector('.exelearning-download__status'), null);
});

test('uses the localised failure message', async () => {
    const env = setup();
    env.window.OMEKA_EXE_DOWNLOAD_I18N = { failed: 'Fallo de descarga' };
    env.fire(format(env, 'pdf'), 'click');
    const frameWindow = env.document.querySelector('iframe').contentWindow;
    env.fire(env.window, 'message', { source: frameWindow, data: { type: 'exelearning-bridge-ready' } });
    await flush();

    env.fire(env.window, 'message', {
        source: frameWindow,
        data: { type: 'OMEKA_REQUEST_EXPORT_ERROR', requestId: 'exe-1', error: 'boom' },
    });
    await flush();

    assert.equal(
        env.document.querySelector('.exelearning-download__status').textContent,
        'Fallo de descarga'
    );
});

test('an unanswered export request times out', async () => {
    const env = setup();
    env.fire(format(env, 'pdf'), 'click');
    const frameWindow = env.document.querySelector('iframe').contentWindow;
    env.fire(env.window, 'message', { source: frameWindow, data: { type: 'exelearning-bridge-ready' } });
    await flush();

    env.timers.tick(120000);
    await flush();

    assert.equal(
        env.document.querySelector('.exelearning-download__status').textContent,
        'Download failed. Please try again.'
    );
});

test('the export iframe times out when the bridge never reports ready', async () => {
    const env = setup();
    env.fire(format(env, 'pdf'), 'click');

    env.timers.tick(60000);
    await flush();

    assert.equal(
        env.document.querySelector('.exelearning-download__status').textContent,
        'Download failed. Please try again.'
    );
});

test('reuses the hidden iframe for a second download of the same media', async () => {
    const env = setup();
    env.fire(format(env, 'pdf'), 'click');
    const iframe = env.document.querySelector('iframe');
    env.fire(env.window, 'message', {
        source: iframe.contentWindow,
        data: { type: 'exelearning-bridge-ready' },
    });
    await flush();

    env.fire(format(env, 'epub3'), 'click');
    await flush();

    assert.equal(env.document.querySelectorAll('iframe').length, 1);
    assert.equal(env.document.querySelector('iframe'), iframe);
    assert.equal(iframe.contentWindow.postedMessages.length, 2);
    assert.equal(iframe.contentWindow.postedMessages[1].message.data.format, 'epub3');
});

test('disposes the iframe after the idle period and creates a new one later', async () => {
    const env = setup();
    env.fire(format(env, 'pdf'), 'click');
    const first = env.document.querySelector('iframe');
    env.fire(env.window, 'message', {
        source: first.contentWindow,
        data: { type: 'exelearning-bridge-ready' },
    });
    await flush();
    env.fire(env.window, 'message', {
        source: first.contentWindow,
        data: { type: 'OMEKA_EXPORT_FILE', requestId: 'exe-1', bytes: new Uint8Array([1]).buffer },
    });
    await flush();

    env.timers.tick(60000);
    assert.equal(env.document.querySelectorAll('iframe').length, 0);
    assert.equal(first.parentNode, null);

    env.fire(format(env, 'pdf'), 'click');
    const second = env.document.querySelector('iframe');
    assert.notEqual(second, first);
});

test('a missing media id is reported and no iframe is created', () => {
    const env = setup({
        html: '<div class="exelearning-download"><a data-format="pdf" data-suffix=".pdf">PDF</a></div>',
    });

    env.fire(format(env, 'pdf'), 'click');

    assert.equal(env.document.querySelector('iframe'), null);
    assert.ok(env.consoleLogs.error.some((line) => line.includes('Missing media id')));
});

test('the split-button menu opens, closes and closes on Escape', () => {
    const env = setup();
    const toggle = env.document.querySelector('.exelearning-download__toggle');
    const menu = env.document.querySelector('.exelearning-download__menu');

    env.fire(toggle, 'click');
    assert.equal(menu.hidden, false);
    assert.equal(menu.getAttribute('data-open'), '1');
    assert.equal(toggle.getAttribute('aria-expanded'), 'true');

    env.fire(toggle, 'click');
    assert.equal(menu.hidden, true);
    assert.equal(menu.hasAttribute('data-open'), false);
    assert.equal(toggle.getAttribute('aria-expanded'), 'false');

    env.fire(toggle, 'click');
    env.fire(env.document, 'keydown', { key: 'Escape' });
    assert.equal(menu.hidden, true);
});

test('routes the content downloadElpx() to the original upload', async () => {
    const calls = [];
    let original;
    const env = setup({
        html: '<div class="exelearning-viewer">'
            + '<iframe class="exelearning-iframe" id="viewer-frame"></iframe>'
            + '<div class="exelearning-download" data-elp-url="/files/original.elpx"'
            + ' data-media-id="9" data-slug="pkg">'
            + '<a data-format="elpx" data-suffix=".elpx">elpx</a></div></div>',
        fetch: (url) => {
            calls.push(url);
            return blobResponse();
        },
        beforeLoad: (env) => {
            original = () => { throw new Error('original download used'); };
            env.document.getElementById('viewer-frame').contentWindow.downloadElpx = original;
        },
    });
    const frame = env.document.getElementById('viewer-frame');

    await frame.contentWindow.downloadElpx();
    await flush();

    assert.notEqual(frame.contentWindow.downloadElpx, original);
    assert.deepEqual(calls, ['/files/original.elpx']);
    assert.equal(env.document._clicks.at(-1).download, 'pkg.elpx');
});

test('does not route content downloads when the .elpx toolbar item is disabled', () => {
    const env = setup({
        html: '<div class="exelearning-viewer">'
            + '<iframe class="exelearning-iframe" id="viewer-frame"></iframe>'
            + '<div class="exelearning-download" data-elp-url="/files/original.elpx" data-media-id="9">'
            + '<a class="exelearning-download__item--disabled" data-format="elpx">elpx</a></div></div>',
        beforeLoad: (env) => {
            env.document.getElementById('viewer-frame').contentWindow.downloadElpx = () => 'original';
        },
    });
    const frame = env.document.getElementById('viewer-frame');

    assert.equal(frame.contentWindow.downloadElpx(), 'original');
});
