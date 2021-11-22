window.onload = () => {
    initializeUI();
    const parents = ui.block(data.focus, 'parent');
    const kids = ui.block(data.focus, 'kids', true);
    document.body.innerHTML = parents + kids;

    ui.loadAvatars();
    ui.connect();

    enableNavigator();
}

const enableNavigator = () => {
    "[id]".nodes().forEach(node => node.addEventListener('click', () => navigateTo(node.id)));
    ".card".nodes().forEach(node => node.addEventListener('click', () => navigateTo("[id]".node(node).id)));
}

const navigateTo = (id) => {
    location.href = location.href.replace(/(\?.+)?$/, `?focus=${id}`);
}