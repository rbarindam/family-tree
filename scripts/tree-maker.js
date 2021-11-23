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
    const hotkeys = {
        Find: 'F',
        Escape: 27,
        Enter: 13
    }

    window.addEventListener('keyup', event => {
        if( event.ctrlKey && event.shiftKey && event.key == hotkeys.Find ) {
            ui.search.input.focus();
        }
    });
    ui.search.input.addEventListener('input', function() {
        const query = this.value;
        ui.search.results.reset();
        if( query?.length >= 2 ) {
            data.byName(query)
            .limit(10)
            .forEach(person => ui.search.results.add(person));
        }
    });
    ui.search.input.addEventListener('keyup', event => {
        if( event.keyCode == hotkeys.Escape ) {
            ui.search.clear.click();
        } else if( event.keyCode == hotkeys.Enter ) {
            ui.search.results.clickDefault();
        }
    });
    ui.search.clear.addEventListener('click', function() {
        ui.search.input.value = "";
        ui.search.results.reset();
    });
}