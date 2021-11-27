String.prototype.loadImage = function() {
    const url = this;
    return new Promise((resolve, reject) => {
        const image = new Image();
        image.addEventListener('load', resolve);
        image.addEventListener('error', reject);
        image.src = url;
    });
}
String.prototype.toInitials = function() {
    const parts = this.replace(/^Lt\.\s+/, '').split(/\s+/);
    if( parts.length > 2 ) parts.splice(1, parts.length - 2);
    return parts.map(part => part[0]).map(initial => initial.toUpperCase()).join('');
}
String.prototype.substitute = function(map) {
    return this.replace(/\{\{(.+?)\}\}/g, (fullMatch, key) => map[key] || "");
}
String.prototype.node = function(container = document) {
    return container.querySelector(this);
}
String.prototype.nodes = function(container = document) {
    return container.querySelectorAll(this);
}
String.prototype.template = function(container = document) {
    return this.node(container)?.innerHTML;
}
String.prototype.person = function() {
    return data.byId(this);
}
Math.randomIndex = (length) => {
    return Math.floor(Math.random() * length);
}
Math.randomInt = (min, max) => {
    let range = ++max - min;
    return Math.randomIndex(range) + min;
}
Math.closeBy = (t, u, approximation = 1) => {
    const isClose = (t, u) => {
        const [tCeil, tFloor] = [t.approxUp(approximation), t.approxDown(approximation)];
        return tFloor <= u && u <= tCeil;
    }
    t = Math.abs(t);
    u = Math.abs(u);
    return isClose(t, u) || isClose(u, t);
}
Number.prototype.isEven = function() {
    return this % 2 == 0;
}
Number.prototype.isOdd = function() {
    return !this.isEven();
}
Number.prototype.middle = function() {
    let floorHalf = Math.floor(this / 2);
    if( this.isOdd() ) ++floorHalf;
    return floorHalf;
}
Number.prototype.approx = function(by = 1, method = Math.round) {
    const sign = this < 0 ? -1 : +1;
    return method((this * sign) / by) * by * sign;
}
Number.prototype.approxUp = function(by = 1) {
    return this.approx(by, Math.ceil);
}
Number.prototype.approxDown = function(by = 1) {
    return this.approx(by, Math.floor);
}
Array.prototype.insert = function(item) {
    this.push(item);
    return this;
}
Array.prototype.distinct = function() {
    return [...new Set(this)];
}
Array.prototype.flatten = function() {
    return this.join('');
}
Array.prototype.stretch = function() {
    return this.filter(Object.notNull).flatMap(Object.self);
}
Array.prototype.first = function() {
    return this.length > 0 ? this[0] : undefined;
}
Array.prototype.remove = function(index) {
    return this.splice(index, 1).first();
}
Array.prototype.drop = function(set) {
    return this.filter(t => !set.has(t));
}
Array.prototype.limit = function(limit) {
    return this.slice(0, limit);
}
Array.prototype.shuffle = function() {
    const removeRandom = () => this.remove(Math.randomIndex(this.length));
    return Array.from({length: this.length}, removeRandom);
}
Array.prototype.index = function(keyMapper, valueMapper = t => t) {
    if( !keyMapper && !(keyMapper instanceof Function) ) throw 'Required Function: KeyMapper';
    if( !valueMapper && !(valueMapper instanceof Function) ) throw 'Required Function: ValueMapper';

    const map = {};
    this.forEach(t => map[keyMapper(t)] = valueMapper(t));
    return map;
}
Object.self = t => t;
Object.isNull = t => !t;
Object.notNull = t => !Object.isNull(t);
Object.randomColor = () => `hsl(${Math.randomInt(0, 360)}, ${Math.randomInt(30, 50)}%, ${Math.randomInt(30, 50)}%)`;

Element.prototype.attr = function(attribute, newValue = null) {
    const oldValue = this.attributes[attribute]?.value;
    if( newValue != undefined ) {
        if( newValue instanceof Function ) {
            newValue = newValue(oldValue, this, this.attributes[attribute]);
        }

        this.setAttribute(attribute, newValue);
    }

    return oldValue;
}
Element.prototype.parent = function(selector = '*') {
    let parent = this.parentElement;
    do {
        if( parent.matches(selector) ) {
            return parent;
        }
    } while( parent = parent.parentElement );
}
Element.prototype.top = function() {
    return this.getBoundingClientRect().top;
}
Element.prototype.bottom = function() {
    return this.getBoundingClientRect().bottom;
}
Element.prototype.left = function() {
    return this.getBoundingClientRect().left;
}
Element.prototype.right = function() {
    return this.getBoundingClientRect().right;
}
Element.prototype.leftOf = function(other) {
    return this.right() < other.left();
}
Element.prototype.below = function(other) {
    return this.top() > other.bottom();
}
Element.prototype.attachLine = function(line) {
    let _timer = () => {};
    ['mouseenter', 'mouseleave'].forEach(event => {
        this.addEventListener(event, () => {
            _timer();
            _timer = timer.loop(() => line.position(), 1, 121);
        });
    })
}

location.parameter = (() => {
    const parameters = location.search.replace(/^\?/, '').split(/&/).map(p => p.split(/=/)).index(t => t[0], t => t[1]);
    return field => parameters[field];
})();

var timer = {
    loop: (fn, delay = 100, loop = 2) => {
        let timerId = setInterval(() => {
            if( --loop <= 0 ) {
                clearInterval(timerId);
            } else {
                fn();
            }
        }, delay);
        return () => clearInterval(timerId);
    },
    run: (fn, delay = 0) => {
        let timerId = setTimeout(fn, delay);
        return () => clearTimeout(timerId);
    },
    enqueue: (() => {
        let timerId;
        let queue = [];
        const runNext = () => {
            if( queue.length ) {
                let it = queue.shift();
                timerId = setTimeout(() => {
                    it.fn();
                    timerId = undefined;
                    runNext();
                }, it.delay);
            }
        }
        return (fn, delay = 1) => {
            queue.push({fn, delay});
            if( !timerId ) runNext();
        };
    })()
};

function enableSearch(search, initial) {
    const hotkeys = {
        Find: 'F',
        Escape: 27,
        Enter: 13
    };

    const putSlow = (() => {
        let timerId;

        const clearTimer = () => {
            timerId && clearInterval(timerId);
            timerId = null;
        }

        const sequence = (results) => {
            let index = 0;
            return {
                hasNext: () => index < results.length,
                next: () => results[index++]
            };
        }

        return (results, delay = 40) => {
            clearTimer();
            if( results?.length ) {
                const queue = sequence(results);
                timerId = setInterval(() => queue.hasNext() ? search.results.add(queue.next()) : clearTimer(), delay);
            }
        }
    })();

    window.addEventListener('keyup', event => {
        if( event.ctrlKey && event.shiftKey && event.key == hotkeys.Find ) {
            search.input.focus();
        }
    });
    search.input.addEventListener('input', function() {
        const query = this.value;
        search.results.reset();
        if( query?.length >= 2 ) {
            putSlow(data.byName(query).shuffle().limit(10), 0);
        }
    });
    search.input.addEventListener('keydown', event => {
        if( event.keyCode == hotkeys.Escape ) {
            search.clear.click();
        } else if( event.keyCode == hotkeys.Enter ) {
            event.preventDefault();
            search.results.clickDefault();
        }
    });
    search.clear.addEventListener('click', function() {
        search.input.value = "";
        search.results.reset();
        putSlow();
    });

    if( initial?.length ) {
        search.input.value = initial;
        search.input.dispatchEvent(new Event('input'));
        setTimeout(() => {
            search.input.dispatchEvent(new KeyboardEvent("keydown", {key: "Enter", keyCode: hotkeys.Enter}));
        }, 10);
    }
}