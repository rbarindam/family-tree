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
        connect: (() => {
            const lineColors = {
                FATHER: '#94e5f3', MOTHER: '#f3e69a',
                HUSBAND: '#ff9f82', WIFE: '#ff8fc3',
                SON: '#85bbf8', DAUGHTER: '#de8af3'
            };
            const offset = (from, to, relation) => {
                if( from.leftOf(to) ) {
                    return [(relation.length * -10) - 20, -40];
                } else if(to.below(from)) {
                    if( to.left() < 500 ) {
                        return [20, -40];
                    } else {
                        return [(relation.length * -10) - 20, -40];
                    }
                } else if( to.leftOf(from) ) {
                    return [20, -40];
                }
            }
            
            let index = 0;
            return (from, to, relation) => {
                const line = new LeaderLine(
                    from, to, {
                        color: lineColors[relation],
                        startPlug: 'square',
                        endPlug: 'arrow2',
                        dropShadow: { color: lineColors[relation], dx: 0, dy: 0, blur: 12, opacity: .4 },
                        endLabel: LeaderLine.captionLabel(relation, {
                            outlineColor: 'hsla(30, 20%, 10%, .7)',
                            offset: offset(from, to, relation)
                        }),
                        path: 'magnet',
                        hide: true
                    }
                );
                timer.enqueue(() => line.show('draw', {duration: 120, timing: 'ease'}), 60);
                [from, to].forEach(node => node.attachLine(line));
            }
        })(),
        view: (() => {
            const perRowItems = 4;
            const cardOf = id => `#${id}`.node()?.parentElement;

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
                    if( index++ % perRowItems == 0 ) {
                        if( box ) box.classList.add('is-rectangle');
                        if( hop ) box = _boxify();
                    }
                    if( hop ) box.innerHTML += _cardify(hop);
                }
            })();

            return (route) => {
                route.forEach(hop => boxify(hop));
                boxify(null);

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
                        return `<div class="option" title="${id}">
                            <input type="radio" name="${field}" id="${field}-${index}" value="${id}"/>
                            <label for="${field}-${index}">${name}${nickname}</label>
                        </div>`;
                    }
                    return {
                        reset: () => container.innerHTML = "",
                        add: (details) => container.innerHTML += pillOfLink(details),
                        selectInput: (selector) => `.option ${selector}`.node(container),
                        clickDefault: () => "input".node(container).click()
                    }
                })()
            }
        }
    }
}