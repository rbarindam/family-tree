let templates;
let data;

window.onload = () => {
    templates = (() => {
        let _templates = {
            block: "#t-person-block".node().innerHTML,
            card: "#t-person-card".node().innerHTML,
            details: "#t-person-details".node().innerHTML,
            kidBlock: "#t-kid-block".node().innerHTML
        };

        return {
            block: (self, parents) => _templates.block.substitute({self, parents: parents.join('')}),
            card: (details) => _templates.card.substitute({details: details.join('')}),
            details: (data) => _templates.details.substitute(data),
            kidBlock: (self, kids) => _templates.kidBlock.substitute({self, kids: kids.join('')})
        }
    })();

    const _focusOn = location.search.replace(/\?focus=([a-zA-Z]+)?$/, "$1");

    fetch('/db/data.json')
    .then(response => response.json())
    .then(_data => data = normalize(_data))
    // .then(() => console.log(data)) // take over from here
    .then(() => populate(data[_focusOn || data.focus]))
    .then(() => fixAvatars())
    .then(() => putPhotosById(data))
    .catch(console.log);
}

const navigateTo = (card) => {
    const id = card.id;
    // const id = "[id]".node(card).attributes["id"].value;
    location.href = location.href.replace(/(\?.+)?$/, `?focus=${id}`);
}

const populate = (main) => {
    const mainCouple = toCouple(main);
    const untilMain = populateUs(mainCouple);
    document.body.innerHTML = untilMain;
    putArrows();

    // const afterMain = populateKids(mainCouple);
    // document.body.innerHTML += `<div class="row kids">${afterMain}</div>`;
    // putKidArrows();
    const afterMain = populateKids(mainCouple);
    document.body.innerHTML += `<div class="kid section">${afterMain}</div>`;
    putKidArrows();
};

const populateKidsOf = (couple) => {
    if( !couple?.length ) {
        return null;
    }
    couple = couple.filter(Object.notNull);
    let self = templates.card(couple.map(templates.details));
    let kids = couple.filter(Object.notNull)
        .flatMap(self => self.children).distinct()
        .map(kid => toCouple(kid).filter(Object.notNull))
        .map(populateKidsOf);

    return templates.kidBlock(self, kids);
}

const populateKids = (us) => us.filter(Object.notNull)
        .flatMap(me => me.children)
        .distinct()
        .map(kid => toCouple(kid).filter(Object.notNull))
        .map(populateKidsOf)
        .join('');

const putKidArrows = () => {
    const transformation = {
        from: e => LeaderLine.pointAnchor(e, { y: '100%' }),
        to: e => LeaderLine.pointAnchor(e, { y: 0 })
    }
    // const us = "body > .kid.block > .row.self > .card".node();
    // ".row.kids > .card".nodes().forEach(kid => connect(us, kid, transformation));

    // connect kids
    let us = "body > .person.block > .row.self > .person.card".node();
    "body > .kid.section > .kid.block > .row.self > .person.card".nodes()
    .forEach(kid => connect(us, kid, transformation));

    // connect grand kids
    ".kid.section .kid.block".nodes().forEach(block => {
        let self = ":scope > .row.self > .card".node(block);
        ":scope > .row.kids > .kid.block > .row.self > .card".nodes(block).forEach(kid => connect(self, kid, transformation));
    });
}

const populateUs = (us) => {
    if( !us?.length ) {
        return null;
    }
    us = us.filter(Object.notNull);
    // console.log({self: us.map(t => t.name).join(), parents: us.map(self => self.parents.map(t => t.name).join()).join('|')})
    let parents = us.filter(Object.notNull).map(self => self.parents).map(populateUs);
    let self = templates.card(us.map(templates.details));
    return templates.block(self, parents);
}

const putArrows = () => {
    ".person.block".nodes().forEach(block => {
        let self = ":scope > .row.self > *".node(block);
        ":scope > .row.parent > *".nodes(block).forEach(parent => connect(parent, self));
    })
}

const toCouple = (he) => {
    return fixCouple([he, he.spouse]);
}

const fixCouple = ([he, she]) => {
    if( he.gender === 'Female' ) {
        [he, she] = [she, he];
    }

    return [ he, she ];
}

const avatar = (() => {
    const limits = {male: 5, female: 4};
    return (person) => {
        let gender = person.gender.toLowerCase();
        let limit = limits[gender];
        return `/db/vectors/${gender}-${Math.randomInt(1, limit)}.jpg`;
    }
})();

const fixAvatars = () => {
    '.person.details'.nodes().forEach(card => {
        let person = data[card.attributes['id'].value];
        let avatar = '.avatar'.node(card);
        let [prop, value] = !person.image ? ['background-color', person.bg] : ['background-image', `url(${person.image})`];
        avatar.style[prop] = value;
    })
};

const randomBg = () => `hsl(${Math.randomInt(0, 360)}, ${Math.randomInt(30, 50)}%, ${Math.randomInt(30, 50)}%)`;

const normalize = ({focus, ...tree}) => {
    const calling = { Male: 'his', Female: 'her' };
    const substitute = ids => (ids || []).map(id => tree[id]);
    const lineColors = { his: '#6698d3', her: '#c565dd' };

    Object.entries(tree).forEach(([id, person]) => {
        person.parents  = substitute(person.parents);
        person.children = substitute(person.children);
        person.spouse = person.spouse && tree[person.spouse];
        person.calling = calling[person.gender];
        person.initials = toInitials(person.name);
        person.bg = randomBg();
        person.color = lineColors[person.calling];
        person.id = id;
        person['data-image'] = person.image && `data-image="${person.image}"`;
        if( person.late ) {
            person.name = 'Lt. ' + person.name;
        }
    });
    return {focus, ...tree};
};

const putPhotosById = ({focus, sample, ...tree}) => Object.values(tree)
        .filter(p => !p.image)
        .map(p => p.id)
        .forEach(putPhotoById);

const putPhotoById = (id) => {
    const autoUrl = `/db/images/${id}.jpg`;
    return fetch(autoUrl).then(response => {
        if( response.ok ) {
            data[id].image = autoUrl;
            const avatar = `#${id} .avatar`.node();
            if( avatar ) {
                avatar.setAttribute('data-image', autoUrl);
                avatar.style['background-color'] = null;
                avatar.style['background-image'] = `url("${autoUrl}")`;
            }
        }
    });
}

const toInitials = (name) => {
    let initials = name.split(/\s+/).map(part => part[0]).map(initial => initial.toUpperCase());
    if( initials.length > 2 ) {
        initials.splice(1, initials.length - 2);
    }
    return initials.join('');
}

const connect = (() => {
    const ids = (node) => {
        let _ids = [];
        "[id]".nodes(node).forEach(idHost => _ids.push(idHost.attributes['id'].value));
        return _ids;
    }
    const persons = (node) => ids(node).map(id => data[id]);
    const noop = t => t;


    return (from, to, transformation = {from: noop, to: noop}) => {
        const _fromIds = new Set(persons(from).flatMap(self => self.children).map(kid => kid.id));
        const _to = persons(to);
        const connectedTo = _to.find(kid => _fromIds.has(kid.id));
        new LeaderLine(transformation.from(from), transformation.to(to), {
            color: connectedTo?.color || '#ebc8a6',
            startPlug: 'square',
            endPlug: 'square',
            dropShadow: true,
            hoverStyle: {
                dash: {animation: true}
            }
        })
    }
})()