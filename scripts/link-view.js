/* ============================================================================
 * FamilyLink — Connection Finder View Controller
 * Preserves the original zigzag snake row layout, color-coded relation arrows,
 * glowing shadows, Swap button, and click-to-jump-to-tree interaction, while
 * upgrading from DFS to BFS shortest path and pure inline SVG connectors.
 * ============================================================================ */

window.FamilyLinkView = (function() {
    'use strict';

    const SVG_NS = 'http://www.w3.org/2000/svg';

    function create(opts) {
        const {
            graph,
            rootEl,
            fromInput,
            fromClear,
            fromDropdown,
            fromChip,
            toInput,
            toClear,
            toDropdown,
            toChip,
            swapBtn,
            findBtn,
            showOnTreeBtn,
            summaryEl,
            stageEl,
            svgEl,
            rowsEl,
            onJumpToPerson,
            onShowPathOnTree,
            onRouteChange
        } = opts;

        let fromId = null;
        let toId = null;
        let lastResult = null;
        let drawTimers = [];

        function makeSvg(tag, attrs = {}) {
            const el = document.createElementNS(SVG_NS, tag);
            Object.entries(attrs).forEach(([k, v]) => el.setAttribute(k, String(v)));
            return el;
        }

        function clearDrawTimers() {
            drawTimers.forEach(t => clearTimeout(t));
            drawTimers = [];
        }

        function renderChip(chipEl, personId) {
            const person = personId ? graph.byPersonId.get(personId) : null;
            if (!person) {
                chipEl.classList.add('hidden');
                chipEl.innerHTML = '';
                return;
            }
            chipEl.innerHTML = '';
            const av = document.createElement('span');
            av.className = 'avatar-box';
            window.FamilyGraph.applyAvatar(av, person);

            const txt = document.createElement('span');
            txt.textContent = window.FamilyGraph.displayName(person) + (person.nickname ? ` / ${person.nickname}` : '');

            chipEl.appendChild(av);
            chipEl.appendChild(txt);
            chipEl.classList.remove('hidden');
        }

        function perRowCount() {
            const w = stageEl.clientWidth || window.innerWidth;
            if (w < 460) return 2;
            if (w < 760) return 3;
            return 4;
        }

        function buildCard(hop, stepIdx, totalSteps) {
            const person = hop.person;
            const card = document.createElement('div');
            card.className = 'link-card' + (stepIdx === 0 || stepIdx === totalSteps - 1 ? ' is-endpoint' : '');
            card.dataset.personId = person.id;
            card.dataset.step = String(stepIdx);
            card.title = 'Click to focus in the full Family Tree';

            const badge = document.createElement('span');
            badge.className = 'link-card-step';
            badge.textContent = stepIdx === 0 ? 'Origin' : (stepIdx === totalSteps - 1 ? 'Target' : `Step ${stepIdx}`);
            card.appendChild(badge);

            const av = document.createElement('div');
            av.className = 'avatar-box';
            window.FamilyGraph.applyAvatar(av, person);
            card.appendChild(av);

            const names = document.createElement('div');
            names.className = 'link-card-names';

            const nameEl = document.createElement('div');
            nameEl.className = 'link-card-name';
            nameEl.textContent = window.FamilyGraph.displayName(person);
            names.appendChild(nameEl);

            if (person.nickname) {
                const nickEl = document.createElement('div');
                nickEl.className = 'link-card-nick';
                nickEl.textContent = person.nickname;
                names.appendChild(nickEl);
            }

            const metaParts = [];
            if (person.gender) metaParts.push(person.gender);
            if (person.life) metaParts.push(person.life);
            if (metaParts.length) {
                const metaEl = document.createElement('div');
                metaEl.className = 'link-card-meta' + (person.late ? ' is-late' : '');
                metaEl.textContent = metaParts.join(', ');
                names.appendChild(metaEl);
            }

            card.appendChild(names);

            card.addEventListener('click', () => {
                if (onJumpToPerson) onJumpToPerson(person.id);
            });

            return card;
        }

        function drawConnectors(hops) {
            clearDrawTimers();
            svgEl.innerHTML = '';
            if (!hops || hops.length < 2 || rootEl.classList.contains('is-hidden')) return;

            const stageRect = stageEl.getBoundingClientRect();
            const w = stageEl.scrollWidth || stageRect.width;
            const h = stageEl.scrollHeight || stageRect.height;
            svgEl.setAttribute('width', String(w));
            svgEl.setAttribute('height', String(h));
            svgEl.setAttribute('viewBox', `0 0 ${w} ${h}`);

            // Unique arrow markers per relation color
            const defs = makeSvg('defs');
            Object.entries(window.FamilyGraph.RELATION_COLORS).forEach(([rel, color]) => {
                const marker = makeSvg('marker', {
                    id: `arrow-${rel}`,
                    viewBox: '0 0 10 10',
                    refX: '8.5',
                    refY: '5',
                    markerWidth: '6.5',
                    markerHeight: '6.5',
                    orient: 'auto-start-reverse'
                });
                marker.appendChild(makeSvg('path', {
                    d: 'M 0 1.2 L 9 5 L 0 8.8 L 2.2 5 z',
                    fill: color
                }));
                defs.appendChild(marker);
            });
            svgEl.appendChild(defs);

            const cards = Array.from(rowsEl.querySelectorAll('.link-card'));
            if (cards.length < 2) return;

            for (let i = 1; i < cards.length; i++) {
                const fromEl = cards[i - 1];
                const toEl = cards[i];
                const rel = hops[i].relation;
                const color = window.FamilyGraph.RELATION_COLORS[rel] || '#ebc8a6';

                const fr = fromEl.getBoundingClientRect();
                const tr = toEl.getBoundingClientRect();

                const fLeft = fr.left - stageRect.left;
                const fRight = fr.right - stageRect.left;
                const fTop = fr.top - stageRect.top;
                const fBottom = fr.bottom - stageRect.top;
                const fCx = (fLeft + fRight) / 2;
                const fCy = (fTop + fBottom) / 2;

                const tLeft = tr.left - stageRect.left;
                const tRight = tr.right - stageRect.left;
                const tTop = tr.top - stageRect.top;
                const tBottom = tr.bottom - stageRect.top;
                const tCx = (tLeft + tRight) / 2;
                const tCy = (tTop + tBottom) / 2;

                const sameRow = Math.abs(fCy - tCy) < 40;
                let d, lx, ly;

                if (sameRow) {
                    const goingRight = tCx > fCx;
                    const sx = goingRight ? fRight + 3 : fLeft - 3;
                    const ex = goingRight ? tLeft - 5 : tRight + 5;
                    const sy = fCy;
                    const ey = tCy;
                    d = `M ${sx} ${sy} L ${ex} ${ey}`;
                    lx = (sx + ex) / 2;
                    ly = sy - 16;
                } else {
                    const sx = fCx;
                    const sy = fBottom + 4;
                    const ex = tCx;
                    const ey = tTop - 6;
                    const midY = (sy + ey) / 2;
                    d = `M ${sx} ${sy} C ${sx} ${midY}, ${ex} ${midY}, ${ex} ${ey}`;
                    lx = (sx + ex) / 2;
                    ly = midY;
                }

                const g = makeSvg('g', { class: 'link-connector-group' });
                const path = makeSvg('path', {
                    class: 'link-connector-path',
                    d,
                    stroke: color,
                    'marker-end': `url(#arrow-${rel})`
                });
                path.style.filter = `drop-shadow(0 0 6px ${color}88)`;

                const pillW = Math.max(52, rel.length * 7.6 + 16);
                const labelBg = makeSvg('rect', {
                    class: 'link-label-bg',
                    x: (lx - pillW / 2).toFixed(1),
                    y: (ly - 10).toFixed(1),
                    width: pillW.toFixed(1),
                    height: '20',
                    rx: '10',
                    stroke: color
                });
                const labelText = makeSvg('text', {
                    class: 'link-label-text',
                    x: lx.toFixed(1),
                    y: ly.toFixed(1),
                    fill: color
                });
                labelText.textContent = rel;

                g.appendChild(path);
                g.appendChild(labelBg);
                g.appendChild(labelText);
                svgEl.appendChild(g);

                // Progressive draw animation honoring original LeaderLine draw effect!
                const skipAnim = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
                const totalLen = path.getTotalLength();
                if (skipAnim) {
                    path.style.strokeDasharray = 'none';
                    path.style.strokeDashoffset = '0';
                    labelBg.style.opacity = '0.96';
                    labelText.style.opacity = '1';
                } else {
                    path.style.strokeDasharray = `${totalLen} ${totalLen}`;
                    path.style.strokeDashoffset = String(totalLen);
                    labelBg.style.opacity = '0';
                    labelText.style.opacity = '0';

                    const timerId = setTimeout(() => {
                        path.style.strokeDashoffset = '0';
                        labelBg.style.transition = 'opacity 200ms ease 180ms';
                        labelText.style.transition = 'opacity 200ms ease 180ms';
                        labelBg.style.opacity = '0.96';
                        labelText.style.opacity = '1';
                    }, 40 + (i - 1) * 95);
                    drawTimers.push(timerId);
                }
            }
        }

        function renderResult(updateHash = true) {
            clearDrawTimers();
            rowsEl.innerHTML = '';
            svgEl.innerHTML = '';

            if (!fromId || !toId) {
                lastResult = null;
                showOnTreeBtn.disabled = true;
                summaryEl.innerHTML = 'Pick two family members to trace the shortest relationship path between them.';
                const empty = document.createElement('div');
                empty.className = 'link-empty';
                empty.textContent = 'Choose an origin and destination above to explore how any two relatives connect.';
                rowsEl.appendChild(empty);
                return;
            }

            const result = graph.findShortestPath(fromId, toId);
            lastResult = result;
            if (!result) {
                showOnTreeBtn.disabled = true;
                summaryEl.innerHTML = 'No connection found between these two entries.';
                const empty = document.createElement('div');
                empty.className = 'link-empty';
                empty.textContent = 'These two entries are not connected in the current tree.';
                rowsEl.appendChild(empty);
                return;
            }

            showOnTreeBtn.disabled = false;
            const hopCount = result.hops.length - 1;
            const fromPerson = graph.byPersonId.get(fromId);
            const toPerson = graph.byPersonId.get(toId);

            if (hopCount === 0) {
                summaryEl.innerHTML = `<span class="summary-badge">Same person</span><span>${window.FamilyGraph.escapeHtml(fromPerson.name)}</span>`;
            } else {
                const chain = result.hops.map(h => window.FamilyGraph.escapeHtml(h.person.name.split(' ')[0])).join(' → ');
                summaryEl.innerHTML = `<span class="summary-badge">${hopCount} ${hopCount === 1 ? 'step' : 'steps'}</span><span>${chain}</span>`;
            }

            const perRow = perRowCount();
            const hops = result.hops;
            for (let i = 0; i < hops.length; i += perRow) {
                const slice = hops.slice(i, i + perRow);
                const row = document.createElement('div');
                row.className = 'link-row' + (slice.length === perRow ? ' is-full' : '');
                slice.forEach((hop, j) => {
                    row.appendChild(buildCard(hop, i + j, hops.length));
                });
                rowsEl.appendChild(row);
            }

            // Measure cards after layout flush, then draw connectors
            const skipAnim = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
            if (skipAnim) {
                void stageEl.offsetHeight;
                drawConnectors(hops);
            } else {
                requestAnimationFrame(() => drawConnectors(hops));
            }

            if (updateHash && onRouteChange) {
                onRouteChange(fromId, toId);
            }
        }

        function setEndpoints(nextFrom, nextTo, updateHash = true) {
            fromId = nextFrom && graph.byPersonId.has(nextFrom) ? nextFrom : graph.getRandomPersonId();
            if (nextTo && graph.byPersonId.has(nextTo)) {
                toId = nextTo;
            } else {
                let candidate = graph.getRandomPersonId();
                for (let tries = 0; tries < 8 && candidate === fromId; tries++) {
                    candidate = graph.getRandomPersonId();
                }
                toId = candidate;
            }
            renderChip(fromChip, fromId);
            renderChip(toChip, toId);
            renderResult(updateHash);
        }

        function redrawIfVisible() {
            if (!rootEl.classList.contains('is-hidden') && lastResult && lastResult.hops) {
                requestAnimationFrame(() => drawConnectors(lastResult.hops));
            }
        }

        // Wire search pickers
        window.FamilySearch.create({
            input: fromInput,
            clearBtn: fromClear,
            dropdown: fromDropdown,
            graph,
            onSelect: (person) => {
                fromId = person.id;
                renderChip(fromChip, fromId);
                renderResult(true);
            }
        });

        window.FamilySearch.create({
            input: toInput,
            clearBtn: toClear,
            dropdown: toDropdown,
            graph,
            onSelect: (person) => {
                toId = person.id;
                renderChip(toChip, toId);
                renderResult(true);
            }
        });

        swapBtn.addEventListener('click', () => {
            const tmp = fromId;
            fromId = toId;
            toId = tmp;
            renderChip(fromChip, fromId);
            renderChip(toChip, toId);
            renderResult(true);
        });

        findBtn.addEventListener('click', (e) => {
            e.preventDefault();
            renderResult(true);
        });

        showOnTreeBtn.addEventListener('click', () => {
            if (fromId && toId && onShowPathOnTree) {
                onShowPathOnTree(fromId, toId);
            }
        });

        let resizeTimer = null;
        window.addEventListener('resize', () => {
            if (rootEl.classList.contains('is-hidden')) return;
            clearTimeout(resizeTimer);
            resizeTimer = setTimeout(() => {
                if (lastResult) renderResult(false);
            }, 140);
        });

        return {
            setEndpoints,
            redrawIfVisible,
            getEndpoints: () => ({ fromId, toId })
        };
    }

    return { create };
})();
