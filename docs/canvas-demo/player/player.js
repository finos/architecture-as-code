const demo = location.hash.slice(1);
const stage = document.getElementById('stage');
const frame = document.getElementById('canvas');
const pointer = document.getElementById('pointer');
const play = document.getElementById('play');
const caption = document.getElementById('caption');

const ARROW = `url("data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><path d="M3 2V21L8 16.5L11.5 24L15 22.5L11.5 15H18Z" fill="white" stroke="#1e1e1e" stroke-width="1.4"/></svg>')}")`;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let at = {x: 700, y: 560};

async function expect(condition, what) {
    for (let waited = 0; waited < 8000; waited += 50) {
        const value = condition();
        if (value) return value;
        await sleep(50);
    }
    throw new Error(`Expected ${what}`);
}

const canvasWindow = () => frame.contentWindow;
const canvasDocument = () => frame.contentDocument;
const find = (selector) => {
    const element = canvasDocument().querySelector(selector);
    if (!element) throw new Error(`Not on the canvas: ${selector}`);
    return element;
};
const centre = (element) => {
    const box = element.getBoundingClientRect();
    return {x: box.x + box.width / 2, y: box.y + box.height / 2};
};

function mouse(target, type, buttons) {
    const Event = canvasWindow().MouseEvent;
    target.dispatchEvent(new Event(type, {bubbles: true, cancelable: true, view: canvasWindow(), clientX: at.x, clientY: at.y, button: 0, buttons}));
}

// Shows the cursor that the canvas sets under the pointer, such as its drop cursor.
function drawPointer() {
    const under = canvasDocument().elementFromPoint(at.x, at.y);
    const cursor = under ? canvasWindow().getComputedStyle(under).cursor : '';
    const image = cursor.match(/^url\(".*?"\)/)?.[0] ?? ARROW;
    pointer.style.backgroundImage = image;
    pointer.style.left = `${at.x - 3}px`;
    pointer.style.top = `${at.y - 2}px`;
}

async function move(to, duration = 900, onStep) {
    const from = at;
    const steps = Math.round(duration / 30);
    for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        const eased = t * t * (3 - 2 * t);
        at = {x: from.x + (to.x - from.x) * eased, y: from.y + (to.y - from.y) * eased};
        onStep?.();
        drawPointer();
        await sleep(30);
    }
}

async function drag(source, target, offset = {x: 0, y: 0}) {
    await move(centre(source));
    mouse(source, 'mousedown', 1);
    const to = centre(target);
    await move({x: to.x + offset.x, y: to.y + offset.y}, 1600, () => mouse(canvasDocument(), 'mousemove', 1));
    await sleep(900);
    drawPointer();
    mouse(canvasDocument(), 'mouseup', 0);
    await sleep(900);
}

async function click(element) {
    await move(centre(element));
    for (const type of ['mousedown', 'mouseup', 'click']) mouse(element, type, type === 'mousedown' ? 1 : 0);
    await sleep(900);
}

const findText = (selector, pattern) => {
    const element = [...canvasDocument().querySelectorAll(selector)].find((e) => pattern.test(e.textContent.trim()));
    if (!element) throw new Error(`Not on the canvas: ${selector} ${pattern}`);
    return element;
};
const shows = (selector) => canvasDocument().querySelector(selector);
const fitButton = () => find('.react-flow__controls-fitview');
// For something that a step before it makes appear.
const appear = (get, what) => expect(() => { try { return get(); } catch { return null; } }, what);

async function doubleClick(element) {
    await move(centre(element));
    for (const type of ['mousedown', 'mouseup', 'click', 'mousedown', 'mouseup', 'click', 'dblclick']) {
        mouse(element, type, type === 'mousedown' ? 1 : 0);
    }
    await sleep(1200);
}

// A drag from the Components pane is a browser drag, not a mouse drag.
async function dropOnCanvas(item, place) {
    await move(centre(item));
    const data = new (canvasWindow().DataTransfer)();
    const drag = (target, type) => target.dispatchEvent(new (canvasWindow().DragEvent)(type, {bubbles: true, cancelable: true, clientX: at.x, clientY: at.y, dataTransfer: data}));
    drag(item, 'dragstart');
    const pane = find('.react-flow').getBoundingClientRect();
    await move({x: pane.x + pane.width * place.x, y: pane.y + pane.height * place.y}, 1200);
    const under = canvasDocument().elementFromPoint(at.x, at.y);
    drag(under, 'dragover');
    drag(under, 'drop');
    drag(item, 'dragend');
    await sleep(800);
}

// The node covers the inner half of a connection point, so aim at a part that shows.
function exposed(handle) {
    const box = handle.getBoundingClientRect();
    const points = [0.5, 0.85, 0.15].flatMap((y) => [{x: box.x + box.width / 2, y: box.y + box.height * y}]);
    return points.find((p) => canvasDocument().elementFromPoint(p.x, p.y) === handle) ?? centre(handle);
}

async function connect(from, to) {
    await move(exposed(from));
    mouse(from, 'mousedown', 1);
    await move(exposed(to), 1200, () => mouse(canvasDocument(), 'mousemove', 1));
    mouse(to, 'mousemove', 1);
    mouse(to, 'mouseup', 0);
    await sleep(900);
}

// Types into a field as React sees it, then leaves the field to save it.
async function type(input, value) {
    const element = await appear(input, `a field for ${value}`);
    await click(element);
    element.focus();
    const prototype = element.tagName === 'TEXTAREA' ? 'HTMLTextAreaElement' : 'HTMLInputElement';
    const setter = Object.getOwnPropertyDescriptor(canvasWindow()[prototype].prototype, 'value').set;
    for (let length = 0; length <= value.length; length++) {
        setter.call(element, value.slice(0, length));
        element.dispatchEvent(new (canvasWindow().Event)('input', {bubbles: true}));
        await sleep(60);
    }
    element.blur();
    await sleep(900);
}

async function collapsePanel() {
    find('[title="Collapse panel"]').click();
    await sleep(100);
}

async function choose(select, value) {
    const element = await appear(select, `the ${value} option`);
    await move(centre(element));
    await sleep(500);
    const setter = Object.getOwnPropertyDescriptor(canvasWindow().HTMLSelectElement.prototype, 'value').set;
    setter.call(element, value);
    element.dispatchEvent(new (canvasWindow().Event)('change', {bubbles: true}));
    await sleep(900);
}

const model = () => JSON.parse(canvasWindow().calmDocument);
const say = (text) => { caption.textContent = text; };
const tools = {say, find, findText, shows, fit: fitButton, click, doubleClick, drag, dropOnCanvas, connect, type, choose, collapsePanel, expect, model};

let shown = [];
function showDocument() {
    // The layout is not what a demo is about
    const {nodes, relationships} = model();
    const lines = JSON.stringify({nodes: nodes.map(({'unique-id': id, name}) => ({'unique-id': id, name})), relationships}, null, 2).split('\n');
    const pre = document.getElementById('json');
    pre.replaceChildren(...lines.flatMap((line) => {
        const added = shown.length && !shown.includes(line);
        const element = document.createElement(added ? 'mark' : 'span');
        element.textContent = line;
        return [element, '\n'];
    }));
    shown = lines;
}

function fit() {
    stage.style.transform = `scale(${Math.min(1, window.innerWidth / 1200)})`;
}

function followTheme() {
    let docs;
    if (window.parent === window) return;
    try { docs = window.parent.document.documentElement; } catch { return; }
    const apply = () => {
        const theme = docs.dataset.theme ?? 'light';
        document.documentElement.dataset.theme = theme;
        if (canvasDocument()) canvasDocument().documentElement.dataset.theme = theme;
    };
    new MutationObserver(apply).observe(docs, {attributes: true, attributeFilter: ['data-theme']});
    frame.addEventListener('load', apply);
    apply();
}

function load() {
    return new Promise((resolve) => {
        frame.addEventListener('load', resolve, {once: true});
        if (frame.hasAttribute('src')) frame.contentWindow.location.reload();
        else frame.src = `canvas.html#${demo}`;
    }).then(async () => {
        await expect(() => canvasDocument().querySelector('.react-flow'), 'the canvas');
        await sleep(600);
        await window.DEMOS[demo].setup?.(tools);
        if (canvasDocument().querySelector('.react-flow__node')) fitButton().click();
        await sleep(300);
        shown = [];
        showDocument();
    });
}

let ready;
play.addEventListener('click', async () => {
    play.hidden = true;
    document.body.dataset.state = 'playing';
    try {
        if (play.textContent !== '▶ Play demo') await (ready = load());
        await ready;
        pointer.hidden = false;
        await window.DEMOS[demo].run(tools);
        document.body.dataset.state = 'done';
    } catch (error) {
        console.error(error);
        say('This demo does not work with this version of the canvas.');
        document.body.dataset.state = 'failed';
    }
    pointer.hidden = true;
    at = {x: 700, y: 560};
    play.textContent = '↻ Play again';
    play.classList.add('again');
    play.hidden = false;
});

window.addEventListener('message', (event) => {
    if (event.origin === location.origin && event.data?.type === 'calmDocument') {
        if (event.data.opened) shown = [];
        showDocument();
    }
});
window.addEventListener('resize', fit);
fit();
followTheme();
if (demo) ready = load();
