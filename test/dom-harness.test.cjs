'use strict';

// Contract tests for test/support/dom.cjs itself. They pin the browser
// semantics the module's JavaScript tests rely on, so a harness change cannot
// silently turn a real assertion into a passing no-op.

const test = require('node:test');
const assert = require('node:assert/strict');
const {
    createEnvironment,
    createTimers,
    createWindowDouble,
} = require('./support/dom.cjs');

test('MutationObserver reports direct children with childList only', () => {
    const env = createEnvironment();
    const observed = env.document.createElement('div');
    env.document.body.appendChild(observed);
    const seen = [];
    const observer = new env.sandbox.MutationObserver((records) => seen.push(...records));
    observer.observe(observed, { childList: true });

    observed.appendChild(env.document.createElement('span'));
    const records = observer.takeRecords();

    assert.equal(records.length, 1);
    assert.equal(records[0].type, 'childList');
    assert.equal(records[0].target, observed);
    assert.equal(records[0].addedNodes.length, 1);
});

test('MutationObserver ignores descendants unless subtree is enabled', () => {
    const env = createEnvironment();
    const observed = env.document.createElement('div');
    const child = env.document.createElement('section');
    observed.appendChild(child);
    env.document.body.appendChild(observed);
    const observer = new env.sandbox.MutationObserver(() => {});
    observer.observe(observed, { childList: true });

    child.appendChild(env.document.createElement('b'));

    assert.deepEqual(observer.takeRecords(), []);
});

test('MutationObserver reports descendants with subtree enabled', () => {
    const env = createEnvironment();
    const observed = env.document.createElement('div');
    const child = env.document.createElement('section');
    observed.appendChild(child);
    env.document.body.appendChild(observed);
    const observer = new env.sandbox.MutationObserver(() => {});
    observer.observe(observed, { childList: true, subtree: true });

    child.appendChild(env.document.createElement('b'));

    const records = observer.takeRecords();
    assert.equal(records.length, 1);
    assert.equal(records[0].target, child);
});

test('MutationObserver defaults childList to false', () => {
    const env = createEnvironment();
    const observed = env.document.createElement('div');
    env.document.body.appendChild(observed);
    const observer = new env.sandbox.MutationObserver(() => {});
    observer.observe(observed, { subtree: true });

    observed.appendChild(env.document.createElement('span'));

    assert.deepEqual(observer.takeRecords(), []);
});

test('events run capture, target then bubble listeners in order', () => {
    const document = createEnvironment().document;
    const root = document.createElement('div');
    const child = document.createElement('a');
    root.appendChild(child);
    const order = [];
    root.addEventListener('click', () => order.push('root-capture'), true);
    child.addEventListener('click', () => order.push('child-target'));
    root.addEventListener('click', () => order.push('root-bubble'));

    child.dispatchEvent({ type: 'click' });

    assert.deepEqual(order, ['root-capture', 'child-target', 'root-bubble']);
});

test('stopPropagation in the capture phase prevents the target and bubble phases', () => {
    const document = createEnvironment().document;
    const root = document.createElement('div');
    const child = document.createElement('a');
    root.appendChild(child);
    const order = [];
    root.addEventListener('click', (event) => {
        order.push('root-capture');
        event.stopPropagation();
    }, true);
    child.addEventListener('click', () => order.push('child-target'));
    root.addEventListener('click', () => order.push('root-bubble'));

    child.dispatchEvent({ type: 'click' });

    assert.deepEqual(order, ['root-capture']);
});

test('stopImmediatePropagation stops the remaining listeners on the same node', () => {
    const document = createEnvironment().document;
    const node = document.createElement('button');
    const order = [];
    node.addEventListener('click', (event) => {
        order.push('first');
        event.stopImmediatePropagation();
    });
    node.addEventListener('click', () => order.push('second'));

    node.dispatchEvent({ type: 'click' });

    assert.deepEqual(order, ['first']);
});

test('non-bubbling events do not reach ancestors', () => {
    const document = createEnvironment().document;
    const root = document.createElement('div');
    const child = document.createElement('input');
    root.appendChild(child);
    const order = [];
    root.addEventListener('focus', () => order.push('root'));
    child.addEventListener('focus', () => order.push('child'));

    child.dispatchEvent({ type: 'focus', bubbles: false });

    assert.deepEqual(order, ['child']);
});

test('preventDefault flips defaultPrevented and dispatchEvent reports it', () => {
    const document = createEnvironment().document;
    const node = document.createElement('a');
    node.addEventListener('click', (event) => event.preventDefault());

    const notCancelled = node.dispatchEvent({ type: 'click' });

    assert.equal(notCancelled, false);
});

test('fake timers run due callbacks in time and registration order', () => {
    const timers = createTimers();
    const order = [];
    timers.setTimeout(() => order.push('late'), 10);
    timers.setTimeout(() => order.push('early'), 5);
    timers.setTimeout(() => order.push('late-second'), 10);

    timers.tick(10);

    assert.deepEqual(order, ['early', 'late', 'late-second']);
    assert.equal(timers.now(), 10);
});

test('fake timers run nested callbacks scheduled inside the same tick', () => {
    const timers = createTimers();
    const order = [];
    timers.setTimeout(() => {
        order.push('outer');
        timers.setTimeout(() => order.push('inner'), 5);
    }, 5);

    timers.tick(10);

    assert.deepEqual(order, ['outer', 'inner']);
});

test('clearTimeout removes a pending callback and intervals repeat', () => {
    const timers = createTimers();
    const order = [];
    const cancelled = timers.setTimeout(() => order.push('never'), 5);
    timers.clearTimeout(cancelled);
    const interval = timers.setInterval(() => order.push('tick'), 5);

    timers.tick(10);
    timers.clearInterval(interval);
    timers.tick(10);

    assert.deepEqual(order, ['tick', 'tick']);
    assert.equal(timers.pending(), 0);
});

test('tick does not run promise callbacks: microtasks need an await', async () => {
    const timers = createTimers();
    const order = [];
    Promise.resolve().then(() => order.push('microtask'));
    timers.setTimeout(() => order.push('timer'), 0);

    timers.tick(0);

    assert.deepEqual(order, ['timer']);
    await Promise.resolve();
    assert.deepEqual(order, ['timer', 'microtask']);
});

test('environments are isolated from each other', () => {
    const first = createEnvironment();
    const second = createEnvironment();
    first.document.body.appendChild(first.document.createElement('p'));

    assert.notEqual(first.document, second.document);
    assert.notEqual(first.window, second.window);
    assert.equal(second.document.body.children.length, 0);
});

test('window.postMessage records the message and the explicit target origin', () => {
    const window = createWindowDouble({ location: { origin: 'https://omeka.test', pathname: '/' } });

    window.postMessage({ type: 'hello' }, 'https://omeka.test');

    assert.deepEqual(window.postedMessages, [
        { message: { type: 'hello' }, targetOrigin: 'https://omeka.test' },
    ]);
});
