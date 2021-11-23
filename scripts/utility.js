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
    return this.node(container).innerHTML;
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
Array.prototype.distinct = function() {
    return [...new Set(this)];
}
Array.prototype.flatten = function() {
    return this.join('');
}
Array.prototype.first = function() {
    return this.length > 0 ? this[0] : undefined;
}
Array.prototype.remove = function(index) {
    return this.splice(index, 1).first();
}
Array.prototype.limit = function(limit) {
    return this.slice(0, limit);
}
Array.prototype.shuffle = function() {
    const removeRandom = () => this.remove(Math.randomIndex(this.length));
    return Array.from({length: this.length}, removeRandom);
}
Object.isNull = t => !t;
Object.notNull = t => !Object.isNull(t);
Object.randomColor = () => `hsl(${Math.randomInt(0, 360)}, ${Math.randomInt(30, 50)}%, ${Math.randomInt(30, 50)}%)`;

Element.prototype.attr = function(attribute, newValue = null) {
    const oldValue = this.attributes[attribute]?.value;
    if( newValue != null && newValue != undefined ) {
        this.setAttribute(attribute, newValue);
    }

    return oldValue;
}