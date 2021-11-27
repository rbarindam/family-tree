var ui = {};
function initializeUI() {
    ui = {
        card: (() => {
            const _body = "#t-card".template();
            return person => {
                let people = !person.spouse ? [person] : [person, person.spouse];
                people = people.map(self => _body.substitute(self)).flatten();
                return `<div class="person couple card" data-kid-count="${person.kids?.length || 0}">${people}</div>`;
            }
        })(),
        block: (() => {
            const _block = "#t-block".template();
            const toThem = {
                parent: person => [person.parent, person.spouse?.parent].filter(Object.notNull),
                kids: person => person.kids
            }
            return (id, isFor, skipSelf = false) => {
                const person = id.person();
                let them = toThem[isFor](person);

                if( them?.length ) {
                    them = them.map(_id => ui.block(_id, isFor)).flatten();
                }

                return _block.substitute({them, isFor, self: skipSelf ? null : ui.card(person)});
            }
        })(),
        loadAvatars: () => {
            "[id].body".nodes().forEach(card => {
                const id = card.id;
                const person = id.person();
                const [image, name] = person.id == id ? [person.image, person.name] : [person.spouse.image, person.spouse.name];

                const avatar = ".avatar".node(card);
                image.loadImage()
                .then(() => avatar.style['background-image'] = `url("${image}")`)
                .catch(() => avatar.attr('aria-nodp', name.toInitials()));
            })
        },
        connect: (() => {
            const lineColors = { his: '#6698d3', her: '#c565dd' };
            const cardOf = id => `#${id}`.node()?.parentElement;
            const atSameHeight = (t, u) => Math.closeBy(t.top(), u.top(), 45);
            const singleChild = parentId => data.byId(parentId).kids.length <= 1;
            const putLine = (parentId, personId) => {
                const parentCard = cardOf(parentId);
                const personCard = cardOf(personId);
                if( parentCard && personCard ) {
                    const line = new LeaderLine(
                        LeaderLine.pointAnchor(parentCard, { x: '100%' }),
                        LeaderLine.pointAnchor(personCard, { x: 0 }), {
                        color: lineColors[data.trueSelf(personId).calling] || '#ebc8a6',
                        startPlug: 'square',
                        endPlug: 'square',
                        dropShadow: true,
                        path: singleChild(parentId) || atSameHeight(parentCard, personCard) ? 'straight' : 'magnet'
                    });
                    [parentCard, personCard].forEach(node => node.attachLine(line));
                }
            }

            return () => {
                "[data-parent]".nodes().forEach(self => {
                    const parentId = self.attr('data-parent');
                    if( parentId?.length ) {
                        const personId = self.id;
                        putLine(parentId, personId);
                    }
                })
            }
        })(),
        glow: (id) => {
            `#${id}`.node().parentElement.classList.add('is-focus');
        },
        spaceOut: () => {
            const limit = 4;
            const perKidSpace = 5;
            '.block.kids .row.them'.nodes().forEach(row => {
                const kidsCount = row.childElementCount;
                if( kidsCount > limit ) {
                    row.style['margin-left'] = `${(kidsCount - limit) * perKidSpace}mm`;
                }
            })
        },

        search: {
            input: "#search".node(),
            clear: ".clear-search".node(),
            results: (() => {
                const container = ".search-results".node();
                const pillOfLink = ({id, name, nickname, late}) => {
                    nickname = (nickname && `<span class="nickname"> / ${nickname}</span>`) || '';
                    if( late ) name = 'Lt. ' + name;
                    return `<a href="?focus=${id}">${name}${nickname}</a>`
                }
                return {
                    reset: () => container.innerHTML = "",
                    add: (details) => container.innerHTML += pillOfLink(details),
                    clickDefault: () => "a:link".node(container).click()
                }
            })()
        }
    }
}