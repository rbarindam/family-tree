String.prototype.substitute = function(map) {
    return this.replace(/\{\{(.+?)\}\}/g, (fullMatch, key) => map[key] || "");
}
String.prototype.node = function(container = document) {
    return container.querySelector(this);
}
String.prototype.nodes = function(container = document) {
    return container.querySelectorAll(this);
}
Math.randomInt = (min, max) => {
    let range = ++max - min;
    return Math.floor(Math.random() * range) + min;
}
Array.prototype.distinct = function() {
    return [...new Set(this)];
}
Object.isNull = t => !t;
Object.notNull = t => !Object.isNull(t);