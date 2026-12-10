'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { createEnvironment } = require('./support/dom.cjs');

const SCRIPT = path.join(__dirname, '..', 'asset', 'js', 'exelearning-thumbnail.js');
const THUMBNAIL = 'https://cdn.test/modules/exelearning/icon.png';

function setup(options = {}) {
    const env = createEnvironment();
    if (options.thumbnail !== undefined ? options.thumbnail : THUMBNAIL) {
        env.document.documentElement.setAttribute(
            'data-exelearning-thumbnail',
            options.thumbnail === undefined ? THUMBNAIL : options.thumbnail
        );
    }
    env.window.exelearningItemIds = options.itemIds || [];
    env.document.body.innerHTML = options.html || '';
    env.loadScript(SCRIPT);
    return env;
}

function img(env) {
    return env.document.querySelector('img');
}

test('replaces a default thumbnail when the item id is in the eXeLearning item list', () => {
    const env = setup({
        itemIds: [14],
        html: '<a href="/admin/item/14"><img src="/files/thumbnails/default.png"></a>',
    });

    const image = img(env);
    assert.equal(image.src, THUMBNAIL);
    assert.equal(image.alt, 'eXeLearning');
    assert.equal(image.dataset.exelearningProcessed, 'true');
});

test('extracts the item id from an edit URL', () => {
    const env = setup({
        itemIds: [14],
        html: '<a href="/admin/item/14/edit"><img src="/files/default.png"></a>',
    });

    assert.equal(img(env).src, THUMBNAIL);
});

test('replaces a thumbnail whose link points directly at a .elpx file', () => {
    const env = setup({
        itemIds: [],
        html: '<a href="/files/lesson.elpx"><img src="/files/default.png"></a>',
    });

    assert.equal(img(env).src, THUMBNAIL);
});

test('matches the thumbnails/default URL variant', () => {
    const env = setup({
        itemIds: [7],
        html: '<a href="/admin/item/7"><img src="/files/thumbnails/default.png"></a>',
    });

    assert.equal(img(env).src, THUMBNAIL);
});

test('leaves thumbnails of non-eXeLearning items alone', () => {
    const env = setup({
        itemIds: [14],
        html: '<a href="/admin/item/99"><img src="/files/default.png"></a>',
    });

    assert.equal(img(env).src, '/files/default.png');
    assert.equal(img(env).alt, '');
    assert.equal(img(env).dataset.exelearningProcessed, undefined);
});

test('ignores images whose src is not a default thumbnail', () => {
    const env = setup({
        itemIds: [14],
        html: '<a href="/admin/item/14"><img src="/files/custom.png"></a>',
    });

    assert.equal(img(env).src, '/files/custom.png');
});

test('skips images that were already processed', () => {
    const env = setup({
        itemIds: [14],
        html: '<a href="/admin/item/14"><img src="/files/default.png" data-exelearning-processed="true"></a>',
    });

    assert.equal(img(env).src, '/files/default.png');
    assert.equal(img(env).alt, '');
});

test('detects .elpx from the surrounding row text', () => {
    const env = setup({
        itemIds: [],
        html: '<table><tr><td><a href="/admin/item/99">Other item</a>'
            + '<img src="/files/default.png"></td><td>course.elpx</td></tr></table>',
    });

    assert.equal(img(env).src, THUMBNAIL);
});

test('detects .elpx through a media-type context row', () => {
    const env = setup({
        itemIds: [],
        html: '<table><tr data-media-type="application/zip"><td>'
            + '<a href="/admin/media/5" title="project.elpx">File</a>'
            + '<img src="/files/default.png"></td></tr></table>',
    });

    assert.equal(img(env).src, THUMBNAIL);
});

test('detects .elpx from a sibling of the resource-link', () => {
    const env = setup({
        itemIds: [],
        html: '<div class="row"><div class="resource-link">'
            + '<img src="/files/default.png"></div><span>project.elpx</span></div>',
    });

    assert.equal(img(env).src, THUMBNAIL);
});

test('does nothing when the thumbnail URL data attribute is missing', () => {
    const env = setup({
        thumbnail: '',
        itemIds: [14],
        html: '<a href="/admin/item/14"><img src="/files/default.png"></a>',
    });

    assert.equal(img(env).src, '/files/default.png');
});

test('replaces thumbnails added later through the MutationObserver', () => {
    const env = setup({ itemIds: [14], html: '' });

    const link = env.document.createElement('a');
    link.setAttribute('href', '/admin/item/14');
    const image = env.document.createElement('img');
    image.setAttribute('src', '/files/default.png');
    link.appendChild(image);
    env.document.body.appendChild(link);

    assert.equal(image.src, '/files/default.png', 'not replaced before mutations flush');

    env.flushMutations();

    assert.equal(image.src, THUMBNAIL);
    assert.equal(image.dataset.exelearningProcessed, 'true');
});

test('the MutationObserver ignores mutation batches without added nodes', () => {
    const env = setup({ itemIds: [14], html: '' });
    const observer = env.observers[0];
    assert.ok(observer, 'thumbnail script should observe the body');

    const link = env.document.createElement('a');
    link.setAttribute('href', '/admin/item/14');
    const image = env.document.createElement('img');
    image.setAttribute('src', '/files/default.png');
    link.appendChild(image);
    env.document.body.appendChild(link);

    // Hand the callback a removal-only batch: it must not re-run the replacer.
    observer.records = [{ type: 'childList', addedNodes: [], removedNodes: [link] }];
    observer.flush();

    assert.equal(image.src, '/files/default.png');
});
