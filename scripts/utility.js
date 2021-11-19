String.prototype.substitute = function(map) {
    return this.replace(/\{\{(.+?)\}\}/g, (fullMatch, key) => map[key]);
}
Math.randomInt = (min, max) => {
    let range = ++max - min;
    return Math.floor(Math.random() * range) + min;
}
Object.isNull = t => !t;
Object.notNull = t => !Object.isNull(t);