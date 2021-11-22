window.onload = () => {
    initializeUI();
    const parents = ui.block(data.focus, 'parent');
    const kids = ui.block(data.focus, 'kids', true);
    "#tree".node().innerHTML = parents + kids;

    ui.loadAvatars();
    ui.connect();

    enableNavigator();
    enableSearch();
}

const enableNavigator = () => {
    "#tree [id]".nodes().forEach(node => node.addEventListener('click', () => navigateTo(node.id)));
    "#tree .card".nodes().forEach(node => node.addEventListener('click', () => navigateTo("[id]".node(node).id)));
}

const navigateTo = (id) => {
    location.href = location.href.replace(/(\?.+)?$/, `?focus=${id}`);
}

const enableSearch = () => {
    ui.search.input.addEventListener('input', function() {
        const query = this.value;
        ui.search.results.reset();
        if( query?.length > 2 ) {
            data.byName(query.toLowerCase())
            .limit(10)
            .forEach(idname => ui.search.results.add(idname));
        }
    });
}