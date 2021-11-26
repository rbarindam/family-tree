var ui = {};
function initializeUI() {
    ui = {
        card: (() => {
            const _body = "#t-card".template();
            return person => _body.substitute(person);
        })(),
        loadAvatars: () => {
            "[id].body".nodes().forEach(card => {
                const id = card.id;
                const person = links[id];
                const avatar = ".avatar".node(card);
                person.image.loadImage()
                .then(() => avatar.style['background-image'] = `url("${person.image}")`)
                .catch(() => avatar.attr('aria-nodp', person.name.toInitials()));
            })
        },
        connect: (from, to, relation) => {
            new LeaderLine(
                from, to, {
                    // color
                    startPlug: 'square',
                    dropShadow: true,
                    middleLabel: LeaderLine.captionLabel(relation, {outlineColor: '#212121'})
                }
            );
        },
        view: (() => {
            const perRowItems = 4;
            const cardOf = id => `#${id}`.node()?.parentElement;
            // const lineColors = { his: '#6698d3', her: '#c565dd' };

            const _box = "#links".node();
            const _boxify = () => {
                _box.innerHTML += '<div class="row"></div>';
                return ".row:last-child".node(_box);
            };

            const _cardify = (() => {
                let last = {id: ''};
                return (hop) => {
                    const _last = last;
                    last = hop;
                    return ui.card({...links[hop.id], previous: _last.id, relation: hop.relation});
                }
            })();
            const boxify = (() => {
                let index = 0;
                let box;
                return (hop) => {
                    if( index++ % perRowItems == 0 ) box = _boxify();
                    box.innerHTML += _cardify(hop);
                }
            })();

            return (route) => {
                route.forEach(hop => boxify(hop));
                "#links .person.card [data-previous]".nodes().forEach(card => {
                    const fromId = card.attr("data-previous");
                    if( fromId?.length ) {
                        const from = cardOf(fromId);
                        ui.connect(from, card.parentElement, card.attr("data-relation"));
                    }
                });
                window.dispatchEvent(new Event('resize'));
            }
        })(),
        
        search: (field) => {
            const root = `.search-boxes.${field}`.node();
            return {
                input: ".searchbox".node(root),
                clear: ".clear-search".node(root),
                results: (() => {
                    let index = 0;
                    const container = ".search-results".node(root);
                    const pillOfLink = ({id, name, nickname, late}) => {
                        nickname = (nickname && `<span class="nickname"> / ${nickname}</span>`) || '';
                        if( late ) name = 'Lt. ' + name;
                        index++;
                        return `<div class="option">
                            <input type="radio" name="${field}" id="${field}-${index}" value="${id}"/>
                            <label for="${field}-${index}">${name}${nickname}</label>
                        </div>`;
                    }
                    return {
                        reset: () => container.innerHTML = "",
                        add: (details) => container.innerHTML += pillOfLink(details),
                        clickDefault: () => "input".node(container).click()
                    }
                })()
            }
        }
    }
}