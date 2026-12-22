/* ============================================================================
 * FamilyTree — Full-Tree View Renderer & Interaction Controller
 * Renders all couple/person units once in a single pan/zoom canvas and
 * highlights ancestors + descendants on both sides while dimming the rest.
 * ============================================================================ */

window.FamilyTreeView = (function() {
    'use strict';

    const SVG_NS = 'http://www.w3.org/2000/svg';
    const MIN_SCALE = 0.16;
    const MAX_SCALE = 2.4;
    const OVERVIEW_THRESHOLD = 0.46;
    const PREVIEW_MAX_SCALE = 0.72;

    function create(opts) {
        const {
            graph,
            viewport,
            world,
            lanesEl,
            edgesSvg,
            nodesEl,
            previewEl,
            zoomPctEl,
            dockEl,
            onOpenLink,
            onSelectionChange
        } = opts;

        const cardEls = new Map();       // unitId -> HTMLElement
        const personHalfEls = new Map(); // personId -> HTMLElement
        const edgeEls = new Map();       // edgeId -> SVGGElement

        let scale = 1;
        let tx = 0;
        let ty = 0;
        let activeSelection = null; // { mode: 'person' | 'path', personId?, unitIds?, edgeIds?, from?, to?, hops? }
        let hoveredUnitId = null;
        let isDragging = false;
        let hasDragged = false;
        let dragStartX = 0;
        let dragStartY = 0;
        let startTx = 0;
        let startTy = 0;
        let animTimer = null;
        const activePointers = new Map();
        let pinchStartDist = 0;
        let pinchStartScale = 1;
        let pinchCenter = { x: 0, y: 0 };
        let pinchStartTx = 0;
        let pinchStartTy = 0;

        // --------------------------------------------------------------------
        // Helpers
        // --------------------------------------------------------------------

        function svgEl(tag, attrs = {}) {
            const el = document.createElementNS(SVG_NS, tag);
            Object.entries(attrs).forEach(([k, v]) => el.setAttribute(k, String(v)));
            return el;
        }

        const reduceMotion = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

        function setTransform(nextTx, nextTy, nextScale, animate = false) {
            scale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, nextScale));
            tx = nextTx;
            ty = nextTy;

            if (animate && !reduceMotion()) {
                world.classList.add('is-animating');
                clearTimeout(animTimer);
                animTimer = setTimeout(() => world.classList.remove('is-animating'), 440);
            } else {
                world.classList.remove('is-animating');
            }

            world.style.transform = `translate(${tx.toFixed(2)}px, ${ty.toFixed(2)}px) scale(${scale.toFixed(4)})`;
            world.classList.toggle('is-overview', scale < OVERVIEW_THRESHOLD);
            if (zoomPctEl) zoomPctEl.textContent = `${Math.round(scale * 100)}%`;
            if (scale >= PREVIEW_MAX_SCALE) hidePreview();
        }

        function fitBounds(bounds, padTop = 76, padBottom = 86, padSide = 36, maxZoom = 1.05, animate = true) {
            if (!bounds) return;
            const vw = viewport.clientWidth || window.innerWidth;
            const vh = viewport.clientHeight || window.innerHeight;
            const availW = Math.max(120, vw - padSide * 2);
            const availH = Math.max(120, vh - padTop - padBottom);
            const targetScale = Math.max(
                MIN_SCALE,
                Math.min(maxZoom, availW / bounds.width, availH / bounds.height)
            );
            const nextTx = padSide + (availW - bounds.width * targetScale) / 2 - bounds.x * targetScale;
            const nextTy = padTop + (availH - bounds.height * targetScale) / 2 - bounds.y * targetScale;
            setTransform(nextTx, nextTy, targetScale, animate);
        }

        function fitAll(animate = true) {
            fitBounds(
                { x: 0, y: 0, width: graph.worldWidth, height: graph.worldHeight },
                64,
                30,
                22,
                0.95,
                animate
            );
        }

        function frameUnitSet(unitSet, animate = true) {
            const bounds = graph.getUnitBounds(unitSet);
            if (!bounds) return;
            fitBounds(bounds, 82, 92, 48, 1.08, animate);
        }

        function zoomBy(factor, pivotX, pivotY, animate = true) {
            const vw = viewport.clientWidth || window.innerWidth;
            const vh = viewport.clientHeight || window.innerHeight;
            const px = pivotX ?? vw / 2;
            const py = pivotY ?? vh / 2;
            const nextScale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, scale * factor));
            const wx = (px - tx) / scale;
            const wy = (py - ty) / scale;
            setTransform(px - wx * nextScale, py - wy * nextScale, nextScale, animate);
        }

        // --------------------------------------------------------------------
        // Build World DOM Once
        // --------------------------------------------------------------------

        function buildEdgePath(edge) {
            const from = graph.positions.get(edge.fromUnit);
            const to = graph.positions.get(edge.toUnit);
            if (!from || !to) return null;

            const sx = from.x + from.w;
            const sy = from.y + from.h / 2;

            // Multi-column leaf shelf: crisp rounded orthogonal bus above the card row (zero card crossings!)
            if (edge.shelfRoute) {
                const { channelY, entryX, targetX, targetY } = edge.shelfRoute;
                const r = 6;
                const dirY = channelY >= sy ? 1 : -1;
                const x1 = Math.max(sx + 8, entryX);
                const dyAbs = Math.abs(channelY - sy);
                const d = dyAbs < 3
                    ? `M ${sx} ${sy} L ${targetX - r} ${sy} Q ${targetX} ${sy} ${targetX} ${targetY}`
                    : [
                        `M ${sx} ${sy}`,
                        `L ${x1 - r} ${sy}`,
                        `Q ${x1} ${sy} ${x1} ${sy + dirY * Math.min(r, dyAbs / 2)}`,
                        `L ${x1} ${channelY - dirY * Math.min(r, dyAbs / 2)}`,
                        `Q ${x1} ${channelY} ${x1 + r} ${channelY}`,
                        `L ${targetX - r} ${channelY}`,
                        `Q ${targetX} ${channelY} ${targetX} ${Math.min(targetY, channelY + r)}`,
                        `L ${targetX} ${targetY}`
                    ].join(' ');
                return { d, sx, sy, ex: targetX, ey: targetY };
            }

            // Standard smooth cubic Bézier left-to-right edge
            const portFrac = edge.portCount > 1
                ? (edge.portIndex === 0 ? 0.30 : 0.70)
                : 0.5;
            const ex = to.x;
            const ey = to.y + to.h * portFrac;
            const dx = Math.max(24, ex - sx);

            let d;
            if (edge.isBridge) {
                // Dedicated sweeping curve inside the column gutter so cross-branch marriages read clearly
                const pull = Math.min(48, Math.max(26, Math.abs(ey - sy) * 0.08));
                d = `M ${sx} ${sy} C ${sx + pull} ${sy}, ${ex - pull} ${ey}, ${ex} ${ey}`;
            } else {
                const ctrl = dx * 0.52;
                d = `M ${sx} ${sy} C ${sx + ctrl} ${sy}, ${ex - ctrl} ${ey}, ${ex} ${ey}`;
            }

            return { d, sx, sy, ex, ey };
        }

        function buildPersonHalf(person, unitId) {
            const half = document.createElement('div');
            half.className = 'person-half';
            if (person.gender) half.dataset.gender = person.gender.toLowerCase();
            half.dataset.personId = person.id;
            half.dataset.unitId = unitId;

            const avatar = document.createElement('div');
            avatar.className = 'avatar-box';
            window.FamilyGraph.applyAvatar(avatar, person);

            const info = document.createElement('div');
            info.className = 'person-info';

            const name = document.createElement('div');
            name.className = 'person-name';
            name.textContent = person.name;
            info.appendChild(name);

            if (person.nickname) {
                const nick = document.createElement('div');
                nick.className = 'person-nick';
                nick.textContent = person.nickname;
                info.appendChild(nick);
            }

            const metaParts = [];
            if (person.gender) metaParts.push(person.gender === 'Male' ? 'M' : 'F');
            if (person.life) metaParts.push(person.life);
            if (metaParts.length) {
                const meta = document.createElement('div');
                meta.className = 'person-meta' + (person.late ? ' is-late' : '');
                meta.textContent = metaParts.join(' · ');
                info.appendChild(meta);
            }

            half.appendChild(avatar);
            half.appendChild(info);

            half.addEventListener('click', (e) => {
                if (hasDragged) return;
                e.stopPropagation();
                selectPerson(person.id, { frame: false, updateHash: true });
            });

            half.addEventListener('dblclick', (e) => {
                e.stopPropagation();
                selectPerson(person.id, { frame: true, updateHash: true });
            });

            personHalfEls.set(person.id, half);
            return half;
        }

        function renderWorld() {
            world.style.width = `${graph.worldWidth}px`;
            world.style.height = `${graph.worldHeight}px`;

            // 1. Subtle generation guide lanes + labels
            const lanesFrag = document.createDocumentFragment();
            graph.lanes.forEach(lane => {
                const laneEl = document.createElement('div');
                laneEl.className = 'gen-lane';
                laneEl.style.left = `${lane.x}px`;
                laneEl.style.width = `${lane.width}px`;
                lanesFrag.appendChild(laneEl);

                const hdr = document.createElement('div');
                hdr.className = 'gen-header';
                hdr.textContent = lane.label;
                hdr.style.left = `${lane.x}px`;
                hdr.style.width = `${lane.width}px`;
                lanesFrag.appendChild(hdr);
            });

            graph.branchMarkers.forEach(marker => {
                const tag = document.createElement('div');
                tag.className = 'branch-tag';
                tag.textContent = marker.label;
                tag.style.left = `${marker.x}px`;
                tag.style.top = `${marker.y}px`;
                lanesFrag.appendChild(tag);
            });
            lanesEl.innerHTML = '';
            lanesEl.appendChild(lanesFrag);

            // 2. Native SVG edge layer
            edgesSvg.setAttribute('width', String(graph.worldWidth));
            edgesSvg.setAttribute('height', String(graph.worldHeight));
            edgesSvg.setAttribute('viewBox', `0 0 ${graph.worldWidth} ${graph.worldHeight}`);
            edgesSvg.innerHTML = '';

            const edgesFrag = document.createDocumentFragment();
            graph.edges.forEach(edge => {
                const geom = buildEdgePath(edge);
                if (!geom) return;
                const colorClass = edge.calling === 'his' ? 'his' : edge.calling === 'her' ? 'her' : 'neutral';
                const g = svgEl('g', { class: 'edge-group', 'data-edge-id': edge.id });
                const path = svgEl('path', {
                    class: `edge-path ${colorClass}${edge.isBridge ? ' is-bridge' : ''}`,
                    d: geom.d
                });
                const startDot = svgEl('rect', {
                    class: `edge-port ${colorClass}`,
                    x: (geom.sx - 2.6).toFixed(1),
                    y: (geom.sy - 2.6).toFixed(1),
                    width: '5.2',
                    height: '5.2',
                    rx: '1.2'
                });
                const endDot = svgEl('rect', {
                    class: `edge-port ${colorClass}`,
                    x: (geom.ex - 2.6).toFixed(1),
                    y: (geom.ey - 2.6).toFixed(1),
                    width: '5.2',
                    height: '5.2',
                    rx: '1.2'
                });
                g.appendChild(path);
                g.appendChild(startDot);
                g.appendChild(endDot);
                edgesFrag.appendChild(g);
                edgeEls.set(edge.id, g);
            });
            edgesSvg.appendChild(edgesFrag);

            // 3. Couple & single node cards
            const nodesFrag = document.createDocumentFragment();
            graph.units.forEach(unit => {
                const pos = graph.positions.get(unit.id);
                if (!pos) return;

                const card = document.createElement('div');
                card.className = 'tree-card' + (unit.spouse ? ' is-couple' : ` is-${String(unit.gender || '').toLowerCase()}`);
                card.dataset.unitId = unit.id;
                card.style.left = `${pos.x}px`;
                card.style.top = `${pos.y}px`;
                card.style.width = `${pos.w}px`;
                card.style.height = `${pos.h}px`;

                card.appendChild(buildPersonHalf(unit, unit.id));
                if (unit.spouse) {
                    card.appendChild(buildPersonHalf(unit.spouse, unit.id));
                }

                const kidTotal = (graph.childUnits.get(unit.id) || []).length;
                if (kidTotal > 0) {
                    const badge = document.createElement('span');
                    badge.className = 'kid-count-dot';
                    badge.textContent = String(kidTotal);
                    badge.title = `${kidTotal} ${kidTotal === 1 ? 'child' : 'children'}`;
                    card.appendChild(badge);
                }

                card.addEventListener('pointerenter', (e) => {
                    if (isDragging || e.pointerType === 'touch') return;
                    hoveredUnitId = unit.id;
                    if (scale < PREVIEW_MAX_SCALE) showPreview(unit, e.clientX, e.clientY);
                });

                card.addEventListener('pointermove', (e) => {
                    if (isDragging || hoveredUnitId !== unit.id) return;
                    if (scale < PREVIEW_MAX_SCALE) positionPreview(e.clientX, e.clientY);
                });

                card.addEventListener('pointerleave', () => {
                    if (hoveredUnitId === unit.id) {
                        hoveredUnitId = null;
                        hidePreview();
                    }
                });

                card.addEventListener('click', (e) => {
                    if (hasDragged) return;
                    e.stopPropagation();
                    selectPerson(unit.id, { frame: false, updateHash: true });
                });

                cardEls.set(unit.id, card);
                nodesFrag.appendChild(card);
            });
            nodesEl.innerHTML = '';
            nodesEl.appendChild(nodesFrag);
        }

        // --------------------------------------------------------------------
        // Overview Hover Preview Card
        // --------------------------------------------------------------------

        function buildPreviewPerson(person) {
            const box = document.createElement('div');
            box.className = 'preview-person';

            const av = document.createElement('div');
            av.className = 'avatar-box';
            window.FamilyGraph.applyAvatar(av, person);

            const name = document.createElement('div');
            name.className = 'preview-name';
            name.textContent = window.FamilyGraph.displayName(person);

            box.appendChild(av);
            box.appendChild(name);

            if (person.nickname) {
                const nick = document.createElement('div');
                nick.className = 'preview-nick';
                nick.textContent = person.nickname;
                box.appendChild(nick);
            }

            const metaBits = [];
            if (person.gender) metaBits.push(person.gender);
            if (person.life) metaBits.push(person.life);
            if (metaBits.length) {
                const meta = document.createElement('div');
                meta.className = 'preview-meta' + (person.late ? ' is-late' : '');
                meta.textContent = metaBits.join(', ');
                box.appendChild(meta);
            }

            return box;
        }

        function showPreview(unit, clientX, clientY) {
            previewEl.innerHTML = '';
            previewEl.classList.toggle('is-couple', !!unit.spouse);
            previewEl.appendChild(buildPreviewPerson(unit));
            if (unit.spouse) previewEl.appendChild(buildPreviewPerson(unit.spouse));
            previewEl.classList.remove('is-hidden');
            positionPreview(clientX, clientY);
        }

        function positionPreview(clientX, clientY) {
            const vw = window.innerWidth;
            const vh = window.innerHeight;
            const pw = previewEl.offsetWidth || 140;
            const ph = previewEl.offsetHeight || 200;
            let left = clientX + 18;
            let top = clientY - ph / 2;
            if (left + pw + 14 > vw) left = clientX - pw - 18;
            if (top < 64) top = 64;
            if (top + ph + 14 > vh) top = vh - ph - 14;
            previewEl.style.left = `${Math.max(10, left)}px`;
            previewEl.style.top = `${Math.max(60, top)}px`;
        }

        function hidePreview() {
            previewEl.classList.add('is-hidden');
        }

        // --------------------------------------------------------------------
        // Dual-Side Highlight & Dim (Zero Clear / Zero Re-render)
        // --------------------------------------------------------------------

        function resetHighlightClasses() {
            world.classList.remove('has-selection');
            cardEls.forEach(el => {
                el.classList.remove(
                    'is-focus', 'is-ancestor', 'is-descendant',
                    'is-side-his', 'is-side-her', 'is-side-both',
                    'is-highlighted', 'is-path-node'
                );
            });
            personHalfEls.forEach(el => el.classList.remove('is-selected-person'));
            edgeEls.forEach(el => el.classList.remove('is-highlighted', 'is-path-edge', 'is-side-his', 'is-side-her'));
        }

        function renderPersonDock(person, sel) {
            dockEl.innerHTML = '';
            const av = document.createElement('div');
            av.className = 'dock-avatar avatar-box';
            window.FamilyGraph.applyAvatar(av, person);

            const text = document.createElement('div');
            text.className = 'dock-text';

            const title = document.createElement('div');
            title.className = 'dock-title';
            title.textContent = window.FamilyGraph.displayName(person) + (person.nickname ? ` / ${person.nickname}` : '');

            const sub = document.createElement('div');
            sub.className = 'dock-sub';
            const ancCount = sel.ancestorUnits.size;
            const descCount = sel.descendantUnits.size;
            sub.textContent = `${ancCount} ancestor ${ancCount === 1 ? 'card' : 'cards'} · ${descCount} descendant ${descCount === 1 ? 'card' : 'cards'}`;
            if (person.life) sub.textContent += ` · ${person.life}`;

            text.appendChild(title);
            text.appendChild(sub);

            const actions = document.createElement('div');
            actions.className = 'dock-actions';

            const frameBtn = document.createElement('button');
            frameBtn.type = 'button';
            frameBtn.className = 'btn btn-sm btn-accent';
            frameBtn.innerHTML = '<svg class="icon" viewBox="0 0 24 24"><path d="M4 9V5a1 1 0 0 1 1-1h4M20 9V5a1 1 0 0 0-1-1h-4M4 15v4a1 1 0 0 0 1 1h4M20 15v4a1 1 0 0 1-1 1h-4"/></svg><span>Frame</span>';
            frameBtn.title = 'Zoom to fit this person\'s highlighted tree';
            frameBtn.addEventListener('click', () => frameUnitSet(sel.highlightedUnits, true));

            const linkBtn = document.createElement('button');
            linkBtn.type = 'button';
            linkBtn.className = 'btn btn-sm';
            linkBtn.innerHTML = '<svg class="icon" viewBox="0 0 24 24"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg><span>Find Link</span>';
            linkBtn.title = 'Find connection path from this person';
            linkBtn.addEventListener('click', () => {
                if (onOpenLink) onOpenLink(person.id, null);
            });

            const closeBtn = document.createElement('button');
            closeBtn.type = 'button';
            closeBtn.className = 'dock-close';
            closeBtn.title = 'Clear highlight (Esc)';
            closeBtn.setAttribute('aria-label', 'Clear highlight');
            closeBtn.innerHTML = '<svg class="icon" viewBox="0 0 24 24"><path d="M18 6 6 18M6 6l12 12"/></svg>';
            closeBtn.addEventListener('click', () => clearSelection(true));

            actions.appendChild(frameBtn);
            actions.appendChild(linkBtn);
            actions.appendChild(closeBtn);

            dockEl.appendChild(av);
            dockEl.appendChild(text);
            dockEl.appendChild(actions);
            dockEl.classList.remove('is-hidden');
        }

        function renderPathDock(fromPerson, toPerson, pathResult) {
            dockEl.innerHTML = '';
            const av = document.createElement('div');
            av.className = 'dock-avatar avatar-box';
            window.FamilyGraph.applyAvatar(av, fromPerson);

            const text = document.createElement('div');
            text.className = 'dock-text';

            const hopCount = Math.max(0, pathResult.hops.length - 1);
            const title = document.createElement('div');
            title.className = 'dock-title';
            title.textContent = `${fromPerson.name} → ${toPerson.name}`;

            const sub = document.createElement('div');
            sub.className = 'dock-sub';
            sub.textContent = hopCount === 0
                ? 'Same person selected'
                : `Highlighted path · ${hopCount} ${hopCount === 1 ? 'step' : 'steps'}`;

            text.appendChild(title);
            text.appendChild(sub);

            const actions = document.createElement('div');
            actions.className = 'dock-actions';

            const frameBtn = document.createElement('button');
            frameBtn.type = 'button';
            frameBtn.className = 'btn btn-sm btn-accent';
            frameBtn.innerHTML = '<svg class="icon" viewBox="0 0 24 24"><path d="M4 9V5a1 1 0 0 1 1-1h4M20 9V5a1 1 0 0 0-1-1h-4M4 15v4a1 1 0 0 0 1 1h4M20 15v4a1 1 0 0 1-1 1h-4"/></svg><span>Frame</span>';
            frameBtn.addEventListener('click', () => frameUnitSet(pathResult.unitIds, true));

            const backBtn = document.createElement('button');
            backBtn.type = 'button';
            backBtn.className = 'btn btn-sm';
            backBtn.innerHTML = '<svg class="icon" viewBox="0 0 24 24"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg><span>View Steps</span>';
            backBtn.addEventListener('click', () => {
                if (onOpenLink) onOpenLink(fromPerson.id, toPerson.id);
            });

            const closeBtn = document.createElement('button');
            closeBtn.type = 'button';
            closeBtn.className = 'dock-close';
            closeBtn.title = 'Clear highlight (Esc)';
            closeBtn.innerHTML = '<svg class="icon" viewBox="0 0 24 24"><path d="M18 6 6 18M6 6l12 12"/></svg>';
            closeBtn.addEventListener('click', () => clearSelection(true));

            actions.appendChild(frameBtn);
            actions.appendChild(backBtn);
            actions.appendChild(closeBtn);

            dockEl.appendChild(av);
            dockEl.appendChild(text);
            dockEl.appendChild(actions);
            dockEl.classList.remove('is-hidden');
        }

        function selectPerson(personId, options = {}) {
            const { frame = false, updateHash = true } = options;
            const sel = graph.getSelectionGraph(personId);
            if (!sel) return;

            resetHighlightClasses();
            world.classList.add('has-selection');

            const applyUnitSide = (uId, roleClass) => {
                const el = cardEls.get(uId);
                if (!el) return;
                const side = sel.unitSides.get(uId) || 'both';
                el.classList.add('is-highlighted', roleClass, `is-side-${side}`);
            };

            sel.ancestorUnits.forEach(uId => applyUnitSide(uId, 'is-ancestor'));
            sel.descendantUnits.forEach(uId => applyUnitSide(uId, 'is-descendant'));

            const focusEl = cardEls.get(sel.focusUnitId);
            if (focusEl) focusEl.classList.add('is-focus', 'is-highlighted');

            const halfEl = personHalfEls.get(sel.focusPersonId);
            if (halfEl) halfEl.classList.add('is-selected-person');

            // Paint highlighted edges on top of dimmed edges without re-creating any node
            sel.highlightedEdges.forEach(eId => {
                const g = edgeEls.get(eId);
                if (g) {
                    const side = sel.edgeSides.get(eId);
                    g.classList.add('is-highlighted');
                    if (side === 'his' || side === 'her') {
                        g.classList.add(`is-side-${side}`);
                    }
                    edgesSvg.appendChild(g);
                }
            });

            const person = graph.byPersonId.get(sel.focusPersonId);
            activeSelection = { mode: 'person', personId: sel.focusPersonId, sel };
            renderPersonDock(person, sel);

            if (frame) {
                frameUnitSet(sel.highlightedUnits, true);
            }

            if (updateHash && onSelectionChange) {
                onSelectionChange({ mode: 'person', personId: sel.focusPersonId });
            }
        }

        function highlightPath(fromId, toId, updateHash = true) {
            const result = graph.findShortestPath(fromId, toId);
            if (!result) return false;

            resetHighlightClasses();
            world.classList.add('has-selection');

            const fromUnit = graph.getUnitId(fromId);
            const toUnit = graph.getUnitId(toId);

            result.unitIds.forEach(uId => {
                const el = cardEls.get(uId);
                if (!el) return;
                el.classList.add('is-highlighted', 'is-path-node');
                if (uId === fromUnit || uId === toUnit) el.classList.add('is-focus');
            });

            const fromHalf = personHalfEls.get(fromId);
            const toHalf = personHalfEls.get(toId);
            if (fromHalf) fromHalf.classList.add('is-selected-person');
            if (toHalf) toHalf.classList.add('is-selected-person');

            result.edgeIds.forEach(eId => {
                const g = edgeEls.get(eId);
                if (g) {
                    g.classList.add('is-highlighted', 'is-path-edge');
                    edgesSvg.appendChild(g);
                }
            });

            const fromPerson = graph.byPersonId.get(fromId);
            const toPerson = graph.byPersonId.get(toId);
            activeSelection = { mode: 'path', fromId, toId, result };
            renderPathDock(fromPerson, toPerson, result);
            frameUnitSet(result.unitIds, true);

            if (updateHash && onSelectionChange) {
                onSelectionChange({ mode: 'path', fromId, toId });
            }
            return true;
        }

        function clearSelection(updateHash = true) {
            if (!activeSelection) return;
            activeSelection = null;
            resetHighlightClasses();
            dockEl.classList.add('is-hidden');
            if (updateHash && onSelectionChange) {
                onSelectionChange(null);
            }
        }

        // --------------------------------------------------------------------
        // Pan / Zoom / Pinch Interactions
        // --------------------------------------------------------------------

        function wireEvents() {
            viewport.addEventListener('wheel', (e) => {
                e.preventDefault();
                hidePreview();
                const rect = viewport.getBoundingClientRect();
                const px = e.clientX - rect.left;
                const py = e.clientY - rect.top;
                const zoomFactor = e.ctrlKey
                    ? Math.exp(-e.deltaY * 0.01)
                    : Math.exp(-e.deltaY * 0.0018);
                zoomBy(zoomFactor, px, py, false);
            }, { passive: false });

            viewport.addEventListener('pointerdown', (e) => {
                if (e.button !== 0 && e.pointerType === 'mouse') return;
                activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

                if (activePointers.size === 2) {
                    const pts = [...activePointers.values()];
                    pinchStartDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1;
                    pinchStartScale = scale;
                    pinchStartTx = tx;
                    pinchStartTy = ty;
                    const rect = viewport.getBoundingClientRect();
                    pinchCenter = {
                        x: (pts[0].x + pts[1].x) / 2 - rect.left,
                        y: (pts[0].y + pts[1].y) / 2 - rect.top
                    };
                    isDragging = true;
                    hasDragged = true;
                    hidePreview();
                    return;
                }

                isDragging = true;
                hasDragged = false;
                dragStartX = e.clientX;
                dragStartY = e.clientY;
                startTx = tx;
                startTy = ty;
                viewport.classList.add('is-panning');
            });

            window.addEventListener('pointermove', (e) => {
                if (!activePointers.has(e.pointerId)) return;
                activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

                if (activePointers.size === 2) {
                    const pts = [...activePointers.values()];
                    const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1;
                    const nextScale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, pinchStartScale * (dist / pinchStartDist)));
                    const wx = (pinchCenter.x - pinchStartTx) / pinchStartScale;
                    const wy = (pinchCenter.y - pinchStartTy) / pinchStartScale;
                    setTransform(pinchCenter.x - wx * nextScale, pinchCenter.y - wy * nextScale, nextScale, false);
                    return;
                }

                if (!isDragging) return;
                const dx = e.clientX - dragStartX;
                const dy = e.clientY - dragStartY;
                if (!hasDragged && Math.hypot(dx, dy) > 5) {
                    hasDragged = true;
                    hidePreview();
                }
                if (hasDragged) {
                    setTransform(startTx + dx, startTy + dy, scale, false);
                }
            });

            const endPointer = (e) => {
                if (!activePointers.has(e.pointerId)) return;
                activePointers.delete(e.pointerId);
                if (activePointers.size === 0) {
                    isDragging = false;
                    viewport.classList.remove('is-panning');
                    // Reset hasDragged right after click event tick
                    setTimeout(() => { hasDragged = false; }, 0);
                }
            };

            window.addEventListener('pointerup', endPointer);
            window.addEventListener('pointercancel', endPointer);

            viewport.addEventListener('click', (e) => {
                if (hasDragged) return;
                if (e.target === viewport || e.target === world || e.target === lanesEl || e.target === nodesEl) {
                    clearSelection(true);
                }
            });

            viewport.addEventListener('dblclick', (e) => {
                if (e.target === viewport || e.target === world || e.target === lanesEl || e.target === nodesEl) {
                    fitAll(true);
                }
            });

            window.addEventListener('keydown', (e) => {
                const tag = (document.activeElement && document.activeElement.tagName) || '';
                if (tag === 'INPUT' || tag === 'TEXTAREA') return;
                if (viewport.offsetParent === null) return;

                if (e.key === 'Escape') {
                    clearSelection(true);
                } else if (e.key === '0') {
                    fitAll(true);
                } else if (e.key === '=' || e.key === '+') {
                    zoomBy(1.25, null, null, true);
                } else if (e.key === '-') {
                    zoomBy(0.8, null, null, true);
                }
            });

            let resizeTimer = null;
            window.addEventListener('resize', () => {
                if (viewport.offsetParent === null) return;
                clearTimeout(resizeTimer);
                resizeTimer = setTimeout(() => {
                    if (!activeSelection) fitAll(false);
                }, 140);
            });
        }

        renderWorld();
        wireEvents();
        fitAll(false);

        return {
            fitAll,
            zoomIn: () => zoomBy(1.28, null, null, true),
            zoomOut: () => zoomBy(0.78, null, null, true),
            selectPerson,
            highlightPath,
            clearSelection,
            getActiveSelection: () => activeSelection
        };
    }

    return { create };
})();
