const ifId = (id, relation) => {
    return id?.length ? {id, relation: relation(id)} : null;
}
const ifIds = (ids, relation) => {
    return ids?.map(id => ifId(id, relation)).filter(Object.notNull);
}

const links = people
.flatMap(self => {
    if( self.spouse ) {
        self.spouse.kids = self.kids;
        self.spouse.spouse = self;
        return [self, self.spouse];
    }

    return [self];
})
.index(self => self.id);

Object.values(links).forEach(self => {
    const parents = ifId(self.parent, id => links[id].gender == 'Male' ? 'FATHER' : 'MOTHER');
    const spouse = ifId(self.spouse?.id, id => links[id].gender == 'Male' ? 'HUSBAND' : 'WIFE');
    const kids = ifIds(self.kids, id => links[id].gender == 'Male' ? 'SON' : 'DAUGHTER');
    self.links = [parents, spouse, kids].stretch()
    return self;
})

const navigated = new Set();
const route = [];
const radiate = (from, to) => {
    if( from.id == to ) {
        route.push(from);
        return from;
    }
    navigated.add(from.id);
    
    const person = links[from.id];
    let connection = person?.links?.filter(link => !navigated.has(link.id)).find(link => radiate(link, to))
    if( connection ) {
        route.push(from);
        return from;
    }
}

const normalize = () => {
    const flipParentCall = { FATHER: 'MOTHER', MOTHER: 'FATHER' };
    const isParentKid = (parent, kid) => links[parent].kids.includes(kid);

    for( let index = 2; index < route.length; ) {
        const self = route[index - 2];
        const other = route[index];

        if( isParentKid(other.id, self.id) ) {
            route.remove(index - 1);
        } else {
            index++;
        }
    }

    route.reverse();
    for( let index = 2; index < route.length; ) {
        const self = route[index - 2];
        const other = route[index];

        if( isParentKid(other.id, self.id) ) {
            const middleman = route.remove(index - 1);
            other.relation = flipParentCall[middleman.relation];
        } else {
            index++;
        }
    }
}

const select = id => {
    return (search) => search.results.selectInput(`[value=${id}]`).click();
}

const random = {
    id: () => {
        let ids = Object.keys(links);
        return ids[Math.floor(ids.length * Math.random())]
    }
}

window.onload = () => {
    initializeUI();
    const from = location.parameter('from') || random.id();
    const to = location.parameter('to') || random.id();
    "#swap".node().attr('href', link => link.substitute({from, to}));

    radiate({id: from, relation: 'origin'}, to);
    normalize();

    ui.view(route);
    ui.loadAvatars();

    focusTree();
    enableSearch(ui.search("from"), links[from].name, select(from))
    enableSearch(ui.search("to"), links[to].name, select(to))
};

focusTree = () => {
    ".card".nodes().forEach(card => {
        card.addEventListener('click', function() {
            const id = "[id]".node(this).attr("id");
            location.href = "/tree/?focus=" + id;
        });
    })
}