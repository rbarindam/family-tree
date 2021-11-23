window.onload = () => {
    initializeUI();
    const parents = ui.block(data.focus, 'parent');
    const kids = ui.block(data.focus, 'kids', true);
    "#tree".node().innerHTML = parents + kids;

    ui.loadAvatars();
    ui.connect();
    ui.glow(data.focus);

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
    };

    const putSlow = (() => {
        let timerId;
        const delay = 40;

        const clearTimer = () => {
            timerId && clearInterval(timerId);
            timerId = null;
        }

        const sequence = (results) => {
            let index = 0;
            return {
                hasNext: () => index < results.length,
                next: () => results[index++]
            };
        }

        return (results) => {
            clearTimer();
            if( results?.length ) {
                const queue = sequence(results);
                timerId = setInterval(() => queue.hasNext() ? ui.search.results.add(queue.next()) : clearTimer(), delay);
            }
        }
    })();

    window.addEventListener('keyup', event => {
        if( event.ctrlKey && event.shiftKey && event.key == hotkeys.Find ) {
            ui.search.input.focus();
        }
    });
    ui.search.mode.button.addEventListener('click', (() => {
        const modeFlip = { search: 'connect', connect: 'search' };
        return () => {
            ui.search.mode.change( modeFlip[ui.search.mode.current()] );
        }
    })());
    ui.search.input.addEventListener('input', function() {
        const query = this.value;
        ui.search.results.reset();
        if( query?.length >= 2 ) {
            putSlow(data.byName(query).shuffle().limit(12));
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
        putSlow();
    });
}