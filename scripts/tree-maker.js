window.onload = () => {
    initializeUI();
    const parents = ui.block(data.focus, 'parent');
    const kids = ui.block(data.focus, 'kids', true);
    "#tree".node().innerHTML = parents + kids;

    ui.loadAvatars();
    ui.glow(data.focus);
    ui.spaceOut();
    ui.connect();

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