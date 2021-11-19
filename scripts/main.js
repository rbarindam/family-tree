let template;
let populate;
let data;

window.onload = () => {
    fetch('/db/data.json')
    .then(response => response.json())
    .then(_data => data = normalize(_data))
    .then(_data => console.log(_data)); // take over from here
}

const avatar = (() => {
    const limits = {male: 5, female: 4};
    return (person) => {
        let gender = person.gender.toLowerCase();
        let limit = limits[gender];
        return `/db/vectors/${gender}-${Math.randomInt(1, limit)}.jpg`;
    }
})();

const normalize = ({focus, ...tree}) => {
    const substitute = ids => (ids || []).map(id => tree[id]);
    Object.values(tree).forEach(person => {
        person.parents  = substitute(person.parents);
        person.children = substitute(person.children);
    });
    return tree;
};