window.onload = () => {
    initializeUI();

    const focus = location.parameter('focus') || random.id();
    const parents = ui.block(focus, 'parent');
    const kids = ui.block(focus, 'kids', true);
    "#tree".node().innerHTML = parents + kids;
    ".family-link".node().attr('href', link => link + focus);

    ui.loadAvatars();
    ui.glow(focus);
    ui.spaceOut();
    timer.run(() => ui.connect(), 1);

    enableNavigator();
    enableSearch(ui.search);
}

const enableNavigator = () => {
    "#tree [id]".nodes().forEach(node => node.addEventListener('click', () => navigateTo(node.id)));
    "#tree .card".nodes().forEach(node => node.addEventListener('click', () => navigateTo("[id]".node(node).id)));
}

const navigateTo = (id) => {
    location.href = location.href.replace(/(\?.+)?$/, `?focus=${id}`);
}



const random = {
    person: () => {
        return people[Math.floor(people.length * Math.random())]
    },
    id: () => {
        return random.person().id
    }
}