/* ============================================================================
 * FamilyTree v2 — Full-Tree View Renderer, Editing Dialogs & Mac Drag/Drop
 * Supports individual blocks, anonymous blocks, placeholder blocks (with
 * Option+Click inline status editor), landscape People Card, Pill-Bar with
 * angled 3-zone drag overlay, ghost line dragging, Trash/New Person FABs,
 * phantom generation columns, sibling/wife/branch reordering, and modals.
 * ============================================================================ */

window.FamilyTreeView = (function() {
    'use strict';

    const SVG_NS = 'http://www.w3.org/2000/svg';
    const MIN_SCALE = 0.14;
    const MAX_SCALE = 2.4;
    const OVERVIEW_THRESHOLD = 0.44;
    const DRAG_THRESHOLD_PX = 6;
    const MAX_PLACEHOLDER_LEN = 10;

    function create(opts) {
        const {
            store,
            initialGraph,
            viewport,
            world,
            lanesEl,
            edgesSvg,
            nodesEl,
            previewEl,
            zoomPctEl,
            countsPillEl,
            printSheetEl,
            dockEl,
            trashBtn,
            newPersonBtn,
            findLinkNavBtn,
            ghostLayer,
            modalRoot,
            onOpenLink,
            onSelectionChange,
            onToast
        } = opts;

        let graph = initialGraph;
        const blockEls = new Map(); // vnodeId -> HTMLElement
        const edgeEls = new Map();  // edgeId -> SVGGElement
        const laneEls = new Map();  // gen -> HTMLElement

        let scale = 1;
        let tx = 0;
        let ty = 0;
        let activeSelection = null; // { mode: 'person'|'path', personId?, viaPlaceholder?: { kind, id, label }, ... }
        let hoveredVNodeId = null;
        let inlineEditorCleanup = null;

        // Pan / pinch state
        let isPanning = false;
        let hasPanned = false;
        let panStartX = 0;
        let panStartY = 0;
        let startTx = 0;
        let startTy = 0;
        let animTimer = null;
        const activePointers = new Map();
        let pinchStartDist = 0;
        let pinchStartScale = 1;
        let pinchCenter = { x: 0, y: 0 };
        let pinchStartTx = 0;
        let pinchStartTy = 0;

        // Unified drag state
        let dragState = null;
        let reorderIndicatorEl = null;
        let dockOverlayEl = null;
        let modalKeyCleanup = null;
        let openModalPersonId = null;

        // --------------------------------------------------------------------
        // Utilities
        // --------------------------------------------------------------------
        function svgEl(tag, attrs = {}) {
            const el = document.createElementNS(SVG_NS, tag);
            Object.entries(attrs).forEach(([k, v]) => el.setAttribute(k, String(v)));
            return el;
        }

        function toast(msg, kind = 'info') {
            if (onToast) onToast(msg, kind);
        }

        const reduceMotion = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

        function setTransform(nextTx, nextTy, nextScale, animate = false) {
            scale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, nextScale));
            tx = nextTx;
            ty = nextTy;

            if (animate && !reduceMotion()) {
                world.classList.add('is-animating');
                clearTimeout(animTimer);
                animTimer = setTimeout(() => world.classList.remove('is-animating'), 420);
            } else {
                world.classList.remove('is-animating');
            }

            world.style.transform = `translate(${tx.toFixed(2)}px, ${ty.toFixed(2)}px) scale(${scale.toFixed(4)})`;
            world.classList.toggle('is-overview', scale < OVERVIEW_THRESHOLD);
            if (zoomPctEl) zoomPctEl.textContent = `${Math.round(scale * 100)}%`;
        }

        function screenToWorld(clientX, clientY) {
            const rect = viewport.getBoundingClientRect();
            return {
                x: (clientX - rect.left - tx) / scale,
                y: (clientY - rect.top - ty) / scale
            };
        }

        function fitBounds(bounds, padTop = 76, padBottom = 88, padSide = 36, maxZoom = 1.04, animate = true) {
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
                104,
                28,
                0.95,
                animate
            );
        }

        function setZoom(targetScale, animate = true) {
            const clamped = Math.max(MIN_SCALE, Math.min(MAX_SCALE, targetScale));
            const vw = viewport.clientWidth || window.innerWidth;
            const vh = viewport.clientHeight || window.innerHeight;
            const px = vw / 2;
            const py = vh / 2;
            const wx = (px - tx) / scale;
            const wy = (py - ty) / scale;
            setTransform(px - wx * clamped, py - wy * clamped, clamped, animate);
        }

        function updateCountsPill() {
            if (!countsPillEl || !graph) return;
            const total = graph.stats ? graph.stats.people : graph.allPeople.length;
            const anon = graph.stats ? graph.stats.anonymous : graph.allPeople.filter(p => p.isAnon).length;
            countsPillEl.innerHTML = `<span>${total}</span><span class="count-sep">/</span><span class="count-anon">${anon}</span>`;
            countsPillEl.title = `${total} total people / ${anon} anonymous (placeholders excluded)`;
        }

        function frameVNodeSet(vnodeSet, animate = true) {
            const bounds = graph.getVNodeBounds(vnodeSet);
            if (!bounds) return;
            fitBounds(bounds, 82, 96, 48, 1.08, animate);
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

        function isInsideRect(clientX, clientY, el) {
            if (!el || el.classList.contains('is-hidden') || el.offsetParent === null) return false;
            const r = el.getBoundingClientRect();
            return clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom;
        }

        function closeModal() {
            if (modalKeyCleanup) {
                modalKeyCleanup();
                modalKeyCleanup = null;
            }
            openModalPersonId = null;
            modalRoot.classList.add('hidden');
            modalRoot.innerHTML = '';
        }

        function showErrorModal(title, message) {
            closeModal();
            modalRoot.innerHTML = '';
            const card = document.createElement('div');
            card.className = 'modal-card';

            const h = document.createElement('h3');
            h.className = 'modal-title';
            h.textContent = title;
            const p = document.createElement('p');
            p.className = 'modal-sub';
            p.textContent = message;

            const actions = document.createElement('div');
            actions.className = 'modal-actions';
            const ok = document.createElement('button');
            ok.type = 'button';
            ok.className = 'btn btn-accent';
            ok.textContent = 'OK';
            ok.addEventListener('click', closeModal);
            actions.appendChild(ok);

            card.appendChild(h);
            card.appendChild(p);
            card.appendChild(actions);
            modalRoot.appendChild(card);
            modalRoot.classList.remove('hidden');

            const onKey = (e) => {
                if (e.key === 'Escape' || e.key === 'Enter') {
                    e.preventDefault();
                    closeModal();
                }
            };
            window.addEventListener('keydown', onKey);
            modalKeyCleanup = () => window.removeEventListener('keydown', onKey);
            ok.focus();
        }

        function closeInlinePlaceholderEditor() {
            if (inlineEditorCleanup) {
                inlineEditorCleanup();
                inlineEditorCleanup = null;
            }
        }

        // --------------------------------------------------------------------
        // Edge Geometry
        // --------------------------------------------------------------------
        function buildEdgePathData(edge) {
            const { sx, sy, ex, ey, kind } = edge;
            if (kind === 'spouse') {
                if (Math.abs(ey - sy) < 2) {
                    return `M ${sx} ${sy} L ${ex} ${ey}`;
                }
                const dx = Math.max(18, Math.abs(ex - sx) * 0.55);
                return `M ${sx} ${sy} C ${sx + dx} ${sy}, ${ex - dx} ${ey}, ${ex} ${ey}`;
            }
            if (kind === 'remarried-chain') {
                // Entry-point (left middle) to entry-point (left middle), bowed cleanly left inside gutter
                const dy = Math.abs(ey - sy);
                const bow = Math.min(82, Math.max(22, dy * 0.2));
                const ctrlX = Math.min(sx, ex) - bow;
                return `M ${sx} ${sy} C ${ctrlX} ${sy}, ${ctrlX} ${ey}, ${ex} ${ey}`;
            }
            if (kind === 'daughter-transition') {
                const dx = Math.abs(ex - sx);
                const ctrl = Math.max(38, Math.min(130, dx * 0.48));
                if (ex >= sx) {
                    return `M ${sx} ${sy} C ${sx + ctrl} ${sy}, ${ex - ctrl} ${ey}, ${ex} ${ey}`;
                }
                // Rare backward cross-gen marriage curve
                const lift = sy < ey ? -44 : 44;
                return `M ${sx} ${sy} C ${sx + 56} ${sy + lift}, ${ex - 56} ${ey + lift}, ${ex} ${ey}`;
            }
            // Mother -> Child smooth left-to-right curve
            const dx = Math.max(28, ex - sx);
            const ctrl = dx * 0.52;
            return `M ${sx} ${sy} C ${sx + ctrl} ${sy}, ${ex - ctrl} ${ey}, ${ex} ${ey}`;
        }

        // --------------------------------------------------------------------
        // Build World DOM
        // --------------------------------------------------------------------
        function buildPlaceholderInlineEditor(node, blockEl) {
            closeInlinePlaceholderEditor();
            hidePreview();

            const prevLabelEl = blockEl.querySelector('.ph-status-label');
            if (prevLabelEl) prevLabelEl.style.visibility = 'hidden';

            const wrap = document.createElement('div');
            wrap.className = 'ph-inline-editor';

            const input = document.createElement('input');
            input.type = 'text';
            input.className = 'ph-inline-input';
            input.maxLength = MAX_PLACEHOLDER_LEN;
            input.value = node.customStatus || '';
            input.placeholder = node.defaultText || 'Status';

            const counter = document.createElement('span');
            counter.className = 'ph-inline-counter';
            const updateCounter = () => {
                counter.textContent = `${input.value.length}/${MAX_PLACEHOLDER_LEN}`;
            };
            updateCounter();

            wrap.appendChild(input);
            wrap.appendChild(counter);
            blockEl.appendChild(wrap);

            const finish = (commit) => {
                const val = input.value;
                wrap.remove();
                if (prevLabelEl) prevLabelEl.style.visibility = '';
                inlineEditorCleanup = null;
                window.removeEventListener('pointerdown', onOutside, true);
                if (commit) {
                    const kind = node.kind === 'daughter-ph' ? 'daughter' : 'wife';
                    const targetId = kind === 'daughter' ? node.personId : node.marriageId;
                    store.setPlaceholderStatus(kind, targetId, val);
                }
            };

            const onOutside = (ev) => {
                if (!wrap.contains(ev.target)) {
                    finish(true);
                }
            };

            input.addEventListener('input', updateCounter);
            input.addEventListener('pointerdown', (e) => e.stopPropagation());
            input.addEventListener('click', (e) => e.stopPropagation());
            input.addEventListener('keydown', (e) => {
                e.stopPropagation();
                if (e.key === 'Enter') {
                    e.preventDefault();
                    finish(true);
                } else if (e.key === 'Escape') {
                    e.preventDefault();
                    finish(false);
                }
            });

            inlineEditorCleanup = () => {
                wrap.remove();
                if (prevLabelEl) prevLabelEl.style.visibility = '';
                window.removeEventListener('pointerdown', onOutside, true);
            };
            setTimeout(() => window.addEventListener('pointerdown', onOutside, true), 0);
            input.focus();
            input.select();
        }

        function buildBlockEl(node) {
            const p = node.person;
            const gCls = `gender-${window.FamilyGraph.genderClass(p.gender)}`;
            const el = document.createElement('div');
            el.dataset.vnodeId = node.id;
            el.dataset.personId = node.personId;
            el.style.left = `${node.x}px`;
            el.style.top = `${node.y}px`;
            el.style.width = `${node.w}px`;
            el.style.height = `${node.h}px`;

            if (node.kind === 'daughter-ph' || node.kind === 'wife-ph') {
                // Placeholder rules take precedence over anonymous rules!
                el.className = `tree-block is-placeholder ${node.kind === 'daughter-ph' ? 'is-daughter-ph' : 'is-wife-ph'}`;
                el.dataset.kind = node.kind;
                if (node.marriageId) el.dataset.marriageId = node.marriageId;

                if (node.kind === 'daughter-ph') {
                    // Internal transition line: left half solid violet, right half dashed violet
                    const lineSvg = svgEl('svg', {
                        class: 'ph-transition-line',
                        viewBox: `0 0 ${node.w} ${node.h}`,
                        preserveAspectRatio: 'none'
                    });
                    const midY = node.h / 2;
                    const midX = node.w / 2;
                    lineSvg.appendChild(svgEl('line', {
                        x1: '0', y1: String(midY), x2: String(midX), y2: String(midY),
                        stroke: 'var(--color-female)', 'stroke-width': '2.2'
                    }));
                    lineSvg.appendChild(svgEl('line', {
                        x1: String(midX), y1: String(midY), x2: String(node.w), y2: String(midY),
                        stroke: 'var(--color-female)', 'stroke-width': '2.2', 'stroke-dasharray': '5 4'
                    }));
                    el.appendChild(lineSvg);
                }

                const lbl = document.createElement('span');
                lbl.className = 'ph-status-label';
                lbl.textContent = node.placeholderText;
                el.appendChild(lbl);
            } else if (p.isAnon) {
                // Anonymous block: transparent background, dashed gender border
                const hasAnonPhoto = store && typeof store.hasImage === 'function' ? store.hasImage(p.id) : false;
                el.className = `tree-block is-anonymous ${gCls}`
                    + (node.subCol === 'right' ? ' is-married-wife' : '')
                    + (p.deceased ? ' is-deceased' : '')
                    + (hasAnonPhoto ? ' has-photo' : '');
                el.dataset.kind = 'anonymous';
                el.title = 'Click to edit anonymous person';
                const anonNote = String(p.note || '').trim();
                const anonLabel = window.FamilyGraph.getAnonymousSpouseLabel(graph, node);

                if (hasAnonPhoto) {
                    const av = document.createElement('div');
                    av.className = 'avatar-box';
                    window.FamilyGraph.applyAvatar(av, p, p.image);
                    el.appendChild(av);

                    if (anonNote || anonLabel) {
                        const info = document.createElement('div');
                        info.className = 'person-info';
                        if (anonNote) {
                            const noteEl = document.createElement('span');
                            noteEl.className = 'anon-note-label';
                            noteEl.textContent = anonNote;
                            info.appendChild(noteEl);
                        } else if (anonLabel) {
                            const lbl = document.createElement('span');
                            lbl.className = 'anon-spouse-label';
                            lbl.textContent = anonLabel;
                            info.appendChild(lbl);
                        }
                        el.appendChild(info);
                    }
                } else if (anonNote) {
                    const noteEl = document.createElement('span');
                    noteEl.className = 'anon-note-label';
                    noteEl.textContent = anonNote;
                    el.appendChild(noteEl);
                } else if (anonLabel) {
                    const lbl = document.createElement('span');
                    lbl.className = 'anon-spouse-label';
                    lbl.textContent = anonLabel;
                    el.appendChild(lbl);
                }
            } else {
                // Regular individual block (no M/F gender marker; married wife gets red border)
                el.className = `tree-block ${gCls}` + (node.subCol === 'right' ? ' is-married-wife' : '') + (p.deceased ? ' is-deceased' : '');
                el.dataset.kind = 'person';

                const av = document.createElement('div');
                av.className = 'avatar-box';
                window.FamilyGraph.applyAvatar(av, p, p.image);

                const info = document.createElement('div');
                info.className = 'person-info';

                const hasRealName = !!String(p.name || '').trim();
                const hasNick = hasRealName && !!p.nickname;
                const years = window.FamilyGraph.formatYears(p);
                const metaText = years || p.note || '';
                const hasMeta = !!metaText;
                const clampCls = (!hasNick && !hasMeta) ? ' clamp-3' : ((!hasNick || !hasMeta) ? ' clamp-2' : '');

                const nameWrap = document.createElement('div');
                nameWrap.className = 'person-name-wrap' + (p.deceased ? ' is-deceased' : '');
                const nameEl = document.createElement('div');
                nameEl.className = 'person-name' + (!hasRealName ? ' is-nick-only' : '') + clampCls;
                nameEl.textContent = window.FamilyGraph.displayName(p, false);
                nameWrap.appendChild(nameEl);
                info.appendChild(nameWrap);

                if (hasNick) {
                    const nickEl = document.createElement('div');
                    nickEl.className = 'person-nick';
                    nickEl.textContent = p.nickname;
                    info.appendChild(nickEl);
                }

                if (hasMeta) {
                    const metaEl = document.createElement('div');
                    metaEl.className = 'person-meta' + (p.deceased ? ' is-late' : '');
                    metaEl.textContent = metaText;
                    info.appendChild(metaEl);
                }

                el.appendChild(av);
                el.appendChild(info);
            }

            // Hover People Card (disabled for anonymous non-placeholder blocks!)
            el.addEventListener('pointerenter', (e) => {
                if (dragState || isPanning || e.pointerType === 'touch') return;
                if (node.kind === 'person' && p.isAnon) return;
                hoveredVNodeId = node.id;
                showPreview(node, el);
            });
            el.addEventListener('pointerleave', () => {
                if (hoveredVNodeId === node.id) {
                    hoveredVNodeId = null;
                    hidePreview();
                }
            });

            // Unified pointerdown starts potential drag (distinguished from click by threshold)
            el.addEventListener('pointerdown', (e) => {
                if (e.button !== 0 && e.pointerType === 'mouse') return;
                if (e.target.closest('.ph-inline-editor')) return;
                e.stopPropagation();

                const startX = e.clientX;
                const startY = e.clientY;
                const altKey = e.altKey;
                let moved = false;

                const onMove = (mv) => {
                    const dx = mv.clientX - startX;
                    const dy = mv.clientY - startY;
                    if (!moved && Math.hypot(dx, dy) >= DRAG_THRESHOLD_PX) {
                        moved = true;
                        hidePreview();
                        startBlockDrag(node, startX, startY, mv.clientX, mv.clientY);
                    } else if (moved && dragState) {
                        updateDrag(mv.clientX, mv.clientY);
                    }
                };

                const onUp = (up) => {
                    window.removeEventListener('pointermove', onMove);
                    window.removeEventListener('pointerup', onUp);
                    window.removeEventListener('pointercancel', onUp);
                    if (moved) {
                        finishDrag(up.clientX, up.clientY);
                    } else {
                        // Click handling
                        if ((node.kind === 'daughter-ph' || node.kind === 'wife-ph') && altKey) {
                            buildPlaceholderInlineEditor(node, el);
                        } else if (node.kind === 'person' && p.isAnon) {
                            // Anonymous block opens edit dialog directly (no pill-bar)
                            openEditDialog(node.personId);
                        } else if (node.kind === 'daughter-ph') {
                            selectPerson(node.personId, {
                                frame: false,
                                updateHash: true,
                                viaPlaceholder: { kind: 'daughter', id: node.personId, label: node.placeholderText }
                            });
                        } else if (node.kind === 'wife-ph') {
                            selectPerson(node.personId, {
                                frame: false,
                                updateHash: true,
                                viaPlaceholder: { kind: 'wife', id: node.marriageId, label: node.placeholderText }
                            });
                        } else {
                            selectPerson(node.personId, { frame: false, updateHash: true, viaPlaceholder: null });
                        }
                    }
                };

                window.addEventListener('pointermove', onMove);
                window.addEventListener('pointerup', onUp);
                window.addEventListener('pointercancel', onUp);
            });

            el.addEventListener('dblclick', (e) => {
                e.stopPropagation();
                if (node.kind === 'person' && p.isAnon) return;
                selectPerson(node.personId, { frame: true, updateHash: true });
            });

            return el;
        }

        function renderWorld() {
            closeInlinePlaceholderEditor();
            blockEls.clear();
            edgeEls.clear();
            laneEls.clear();

            world.style.width = `${graph.worldWidth}px`;
            world.style.height = `${graph.worldHeight}px`;

            // 1. Generation lanes + phantom left/right lanes + branch tags
            const lanesFrag = document.createDocumentFragment();
            graph.lanes.forEach(lane => {
                const laneEl = document.createElement('div');
                laneEl.className = 'gen-lane';
                laneEl.dataset.gen = String(lane.gen);
                laneEl.style.left = `${lane.x}px`;
                laneEl.style.width = `${lane.width}px`;
                lanesFrag.appendChild(laneEl);
                laneEls.set(lane.gen, laneEl);

                const hdr = document.createElement('div');
                hdr.className = 'gen-header';
                hdr.textContent = lane.label;
                hdr.style.left = `${lane.x}px`;
                hdr.style.width = `${lane.width}px`;
                lanesFrag.appendChild(hdr);
            });

            graph.phantomLanes.forEach(lane => {
                const laneEl = document.createElement('div');
                laneEl.className = 'gen-lane is-phantom';
                laneEl.dataset.gen = String(lane.gen);
                laneEl.style.left = `${lane.x}px`;
                laneEl.style.width = `${lane.width}px`;
                lanesFrag.appendChild(laneEl);
                laneEls.set(lane.gen, laneEl);

                const hdr = document.createElement('div');
                hdr.className = 'gen-header is-phantom';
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

            // 2. SVG Edges
            edgesSvg.setAttribute('width', String(graph.worldWidth));
            edgesSvg.setAttribute('height', String(graph.worldHeight));
            edgesSvg.setAttribute('viewBox', `0 0 ${graph.worldWidth} ${graph.worldHeight}`);
            edgesSvg.innerHTML = '';

            const edgesFrag = document.createDocumentFragment();
            graph.edges.forEach(edge => {
                const d = buildEdgePathData(edge);
                const g = svgEl('g', { class: 'edge-group', 'data-edge-id': edge.id });
                const path = svgEl('path', {
                    class: `edge-path ${edge.colorKey}${edge.dashed ? ' is-dashed' : ''}`,
                    d
                });
                const hit = svgEl('path', {
                    class: `edge-hit${edge.deletable ? '' : ' is-not-deletable'}`,
                    d
                });
                const startDot = svgEl('circle', {
                    class: `edge-port ${edge.colorKey}`,
                    cx: edge.sx.toFixed(1),
                    cy: edge.sy.toFixed(1),
                    r: '2.6'
                });
                const endDot = svgEl('circle', {
                    class: `edge-port ${edge.colorKey}`,
                    cx: edge.ex.toFixed(1),
                    cy: edge.ey.toFixed(1),
                    r: '2.6'
                });

                if (edge.deletable) {
                    hit.addEventListener('pointerdown', (e) => {
                        if (e.button !== 0 && e.pointerType === 'mouse') return;
                        e.stopPropagation();
                        const startX = e.clientX;
                        const startY = e.clientY;
                        let moved = false;

                        const onMove = (mv) => {
                            if (!moved && Math.hypot(mv.clientX - startX, mv.clientY - startY) >= DRAG_THRESHOLD_PX) {
                                moved = true;
                                hidePreview();
                                startEdgeDrag(edge, g, d, startX, startY, mv.clientX, mv.clientY);
                            } else if (moved && dragState) {
                                updateDrag(mv.clientX, mv.clientY);
                            }
                        };
                        const onUp = (up) => {
                            window.removeEventListener('pointermove', onMove);
                            window.removeEventListener('pointerup', onUp);
                            window.removeEventListener('pointercancel', onUp);
                            if (moved) finishDrag(up.clientX, up.clientY);
                        };
                        window.addEventListener('pointermove', onMove);
                        window.addEventListener('pointerup', onUp);
                        window.addEventListener('pointercancel', onUp);
                    });
                }

                g.appendChild(path);
                g.appendChild(startDot);
                g.appendChild(endDot);
                g.appendChild(hit);
                edgesFrag.appendChild(g);
                edgeEls.set(edge.id, g);
            });
            edgesSvg.appendChild(edgesFrag);

            // 3. Individual, Anonymous & Placeholder Blocks
            const childExitCounts = new Map();
            const wifeExitCounts = new Map();
            const husbandCountByWife = new Map();
            graph.edges.forEach(edge => {
                if (edge.kind === 'child') {
                    childExitCounts.set(edge.fromV, (childExitCounts.get(edge.fromV) || 0) + 1);
                } else if (edge.kind === 'spouse') {
                    wifeExitCounts.set(edge.fromV, (wifeExitCounts.get(edge.fromV) || 0) + 1);
                    if (edge.wifeId) {
                        const prev = husbandCountByWife.get(edge.wifeId);
                        if (prev) {
                            prev.husbandIds.add(edge.husbandId);
                            prev.wifeVNodes.add(edge.toV);
                        } else {
                            husbandCountByWife.set(edge.wifeId, {
                                husbandIds: new Set([edge.husbandId]),
                                wifeVNodes: new Set([edge.toV])
                            });
                        }
                    }
                }
            });

            const wifeEntranceHusbandCount = new Map();
            husbandCountByWife.forEach(info => {
                if (info.husbandIds.size >= 2) {
                    info.wifeVNodes.forEach(vId => {
                        wifeEntranceHusbandCount.set(vId, info.husbandIds.size);
                    });
                }
            });

            const nodesFrag = document.createDocumentFragment();
            graph.vnodes.forEach(node => {
                const el = buildBlockEl(node);
                const childCount = childExitCounts.get(node.id) || 0;
                const wifeCount = wifeExitCounts.get(node.id) || 0;
                const husbandCount = wifeEntranceHusbandCount.get(node.id) || 0;
                if (childCount >= 1) {
                    const badge = document.createElement('span');
                    badge.className = 'exit-count-badge is-child';
                    badge.textContent = String(childCount);
                    badge.title = `${childCount} ${childCount === 1 ? 'child' : 'children'}`;
                    el.appendChild(badge);
                } else if (wifeCount >= 2) {
                    const badge = document.createElement('span');
                    badge.className = 'exit-count-badge is-spouse';
                    badge.textContent = String(wifeCount);
                    badge.title = `${wifeCount} wives`;
                    el.appendChild(badge);
                }
                if (husbandCount >= 2) {
                    const hBadge = document.createElement('span');
                    hBadge.className = 'exit-count-badge is-entrance is-spouse';
                    hBadge.textContent = String(husbandCount);
                    hBadge.title = `${husbandCount} husbands`;
                    el.appendChild(hBadge);
                }
                blockEls.set(node.id, el);
                nodesFrag.appendChild(el);
            });
            nodesEl.innerHTML = '';
            nodesEl.appendChild(nodesFrag);
            updateCountsPill();
        }

        function setGraph(nextGraph) {
            const prevSel = activeSelection;
            graph = nextGraph;
            renderWorld();

            if (prevSel && prevSel.mode === 'person' && graph.byPersonId.has(prevSel.personId)) {
                selectPerson(prevSel.personId, {
                    frame: false,
                    updateHash: false,
                    viaPlaceholder: prevSel.viaPlaceholder || null
                });
            } else if (prevSel && prevSel.mode === 'path' && graph.byPersonId.has(prevSel.fromId) && graph.byPersonId.has(prevSel.toId)) {
                highlightPath(prevSel.fromId, prevSel.toId, false, false);
            } else {
                activeSelection = null;
                dockEl.classList.add('is-hidden');
            }
        }

        // --------------------------------------------------------------------
        // Landscape Material Hover People Card (anchored to person block)
        // --------------------------------------------------------------------
        function showPreview(node, anchorEl) {
            const p = node.person;
            if (!p) return;
            const gCls = `gender-${window.FamilyGraph.genderClass(p.gender)}`;
            const wifeCls = node.subCol === 'right' ? ' is-married-wife' : '';
            const decCls = p.deceased ? ' is-deceased' : '';
            previewEl.className = `hover-preview ${gCls}${wifeCls}${decCls} arrow-right`;
            previewEl.innerHTML = '';

            const media = document.createElement('div');
            media.className = 'preview-media';

            const mountFallbackAvatar = () => {
                media.innerHTML = '';
                media.classList.add('is-no-photo');
                const av = document.createElement('div');
                av.className = 'avatar-box';
                av.style.backgroundColor = window.FamilyGraph.genderBgColor(p.gender);
                av.setAttribute('data-initials', window.FamilyGraph.toInitials(p));
                media.appendChild(av);
            };

            if (p.image) {
                const img = document.createElement('img');
                img.className = 'preview-photo';
                img.alt = '';
                img.decoding = 'async';
                img.onerror = () => {
                    mountFallbackAvatar();
                    positionPreview(anchorEl);
                };
                img.src = p.image;
                media.appendChild(img);
            } else {
                mountFallbackAvatar();
            }

            const body = document.createElement('div');
            body.className = 'preview-body';

            if (node.kind === 'daughter-ph' || node.kind === 'wife-ph') {
                const st = document.createElement('span');
                st.className = `preview-status ${node.kind === 'daughter-ph' ? 'is-daughter' : 'is-wife'}`;
                st.textContent = node.placeholderText;
                body.appendChild(st);
            }

            const hasRealName = !!String(p.name || '').trim();
            const nameWrap = document.createElement('div');
            nameWrap.className = 'preview-name-wrap' + (p.deceased ? ' is-deceased' : '');
            const nameEl = document.createElement('div');
            nameEl.className = 'preview-name' + (!hasRealName ? ' is-nick-only' : '');
            nameEl.textContent = window.FamilyGraph.displayName(p, false) || '(Unnamed)';
            nameWrap.appendChild(nameEl);
            body.appendChild(nameWrap);

            if (hasRealName && p.nickname) {
                const nickEl = document.createElement('div');
                nickEl.className = 'preview-nick';
                nickEl.textContent = p.nickname;
                body.appendChild(nickEl);
            }

            const years = window.FamilyGraph.formatYears(p);
            if (years) {
                const metaEl = document.createElement('div');
                metaEl.className = 'preview-meta' + (p.deceased ? ' is-late' : '');
                metaEl.textContent = years;
                body.appendChild(metaEl);
            }

            if (p.note) {
                const noteEl = document.createElement('div');
                noteEl.className = 'preview-note';
                noteEl.textContent = p.note;
                body.appendChild(noteEl);
            }

            const arrow = document.createElement('span');
            arrow.className = 'preview-arrow';

            previewEl.appendChild(media);
            previewEl.appendChild(body);
            previewEl.appendChild(arrow);
            positionPreview(anchorEl);
        }

        function positionPreview(anchorEl) {
            if (!anchorEl) return;
            const rect = anchorEl.getBoundingClientRect();
            const anchorMidX = rect.left + rect.width / 2;
            const anchorMidY = rect.top + rect.height / 2;

            const vw = window.innerWidth;
            const vh = window.innerHeight;
            const pw = 283;
            const ph = 120;
            const gap = 12;

            previewEl.classList.remove('arrow-right', 'arrow-left', 'arrow-top');

            // Default: LEFT middle of the person block
            let left = rect.left - pw - gap;
            let top = anchorMidY - ph / 2;
            let arrowClass = 'arrow-right';

            if (left < 10) {
                // Flip to RIGHT side of the person block
                left = rect.right + gap;
                arrowClass = 'arrow-left';
            }
            if (top < 64) {
                if (rect.bottom + gap + ph < vh - 10) {
                    top = rect.bottom + gap;
                    left = Math.max(10, Math.min(vw - pw - 10, anchorMidX - pw / 2));
                    arrowClass = 'arrow-top';
                } else {
                    top = 64;
                }
            } else if (top + ph > vh - 12) {
                top = vh - ph - 12;
            }

            previewEl.classList.add(arrowClass);
            if (arrowClass === 'arrow-top') {
                const ap = Math.max(18, Math.min(pw - 18, anchorMidX - left));
                previewEl.style.setProperty('--arrow-pos', `${ap}px`);
            } else {
                const ap = Math.max(18, Math.min(ph - 18, anchorMidY - top));
                previewEl.style.setProperty('--arrow-pos', `${ap}px`);
            }
            previewEl.style.left = `${Math.round(left)}px`;
            previewEl.style.top = `${Math.round(top)}px`;
        }

        function hidePreview() {
            previewEl.classList.add('is-hidden');
        }

        // --------------------------------------------------------------------
        // Selection & Highlight (Yellow own tree / Red spouse lineage)
        // --------------------------------------------------------------------
        function resetHighlightClasses() {
            world.classList.remove('has-selection');
            blockEls.forEach(el => el.classList.remove('is-focus', 'is-yellow', 'is-red', 'is-path'));
            edgeEls.forEach(el => el.classList.remove('is-yellow', 'is-red', 'is-path'));
        }

        function renderPersonDock(person, sel, viaPlaceholder) {
            dockEl.innerHTML = '';
            dockEl.classList.remove('is-ph-daughter', 'is-ph-wife');
            if (viaPlaceholder) {
                dockEl.classList.add(viaPlaceholder.kind === 'daughter' ? 'is-ph-daughter' : 'is-ph-wife');
            }

            const av = document.createElement('div');
            av.className = 'dock-avatar avatar-box';
            const isWife = (graph.wifeMarriages.get(person.id) || []).length > 0;
            av.style.borderColor = isWife
                ? 'var(--color-spouse)'
                : (person.gender === 'M'
                    ? 'var(--color-male)'
                    : (person.gender === 'F' ? 'var(--color-female)' : 'var(--color-unknown)'));
            window.FamilyGraph.applyAvatar(av, person, person.image);

            const text = document.createElement('div');
            text.className = 'dock-text';

            const titleRow = document.createElement('div');
            titleRow.className = 'dock-title-row';

            const titleWrap = document.createElement('div');
            titleWrap.className = 'dock-title-wrap' + (person.deceased ? ' is-deceased' : '');

            const title = document.createElement('div');
            title.className = 'dock-title';
            const hasReal = !!String(person.name || '').trim();
            if (hasReal) {
                title.textContent = window.FamilyGraph.displayName(person, false);
                if (person.nickname) {
                    const sep = document.createElement('span');
                    sep.className = 'dock-nick';
                    sep.textContent = ` / ${person.nickname}`;
                    title.appendChild(sep);
                }
            } else if (person.nickname) {
                title.className = 'dock-title dock-nick';
                title.textContent = window.FamilyGraph.displayName(person, false);
            } else {
                title.textContent = '(Anonymous)';
            }
            titleWrap.appendChild(title);
            titleRow.appendChild(titleWrap);

            if (viaPlaceholder) {
                const phBadge = document.createElement('span');
                phBadge.className = `dock-ph-badge ${viaPlaceholder.kind === 'daughter' ? 'is-daughter' : 'is-wife'}`;
                phBadge.textContent = viaPlaceholder.label;
                titleRow.appendChild(phBadge);
            }

            const sub = document.createElement('div');
            sub.className = 'dock-sub';
            sub.textContent = window.FamilyGraph.formatPersonSummary(person, sel, graph);

            text.appendChild(titleRow);
            text.appendChild(sub);

            const actions = document.createElement('div');
            actions.className = 'dock-actions';

            const frameBtn = document.createElement('button');
            frameBtn.type = 'button';
            frameBtn.className = 'btn btn-sm btn-accent';
            frameBtn.innerHTML = '<svg class="icon" viewBox="0 0 24 24"><path d="M4 9V5a1 1 0 0 1 1-1h4M20 9V5a1 1 0 0 0-1-1h-4M4 15v4a1 1 0 0 0 1 1h4M20 15v4a1 1 0 0 1-1 1h-4"/></svg><span>Frame</span>';
            frameBtn.title = "Zoom to fit this person's highlighted tree";
            frameBtn.addEventListener('click', () => frameVNodeSet(sel.highlightedVNodes, true));

            // Find Link: icon-only circular button
            const linkBtn = document.createElement('button');
            linkBtn.type = 'button';
            linkBtn.className = 'btn-icon-circle';
            linkBtn.title = 'Find connection path from this person';
            linkBtn.setAttribute('aria-label', 'Find link');
            linkBtn.innerHTML = '<svg class="icon" viewBox="0 0 24 24"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>';
            linkBtn.addEventListener('click', () => {
                if (onOpenLink) onOpenLink(person.id, null);
            });

            // Edit icon button (replaces Close icon; Esc or clicking blank closes dock!)
            const editBtn = document.createElement('button');
            editBtn.type = 'button';
            editBtn.className = 'btn-icon-circle';
            editBtn.title = 'Edit person details';
            editBtn.setAttribute('aria-label', 'Edit person');
            editBtn.innerHTML = '<svg class="icon" viewBox="0 0 24 24"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z"/></svg>';
            editBtn.addEventListener('click', () => openEditDialog(person.id));

            actions.appendChild(frameBtn);
            actions.appendChild(linkBtn);
            actions.appendChild(editBtn);

            dockEl.appendChild(av);
            dockEl.appendChild(text);
            dockEl.appendChild(actions);
            dockEl.classList.remove('is-hidden');
        }

        function renderPathDock(fromPerson, toPerson, result) {
            dockEl.innerHTML = '';
            dockEl.classList.remove('is-ph-daughter', 'is-ph-wife');

            const av = document.createElement('div');
            av.className = 'dock-avatar avatar-box';
            const fromIsWife = (graph.wifeMarriages.get(fromPerson.id) || []).length > 0;
            av.style.borderColor = fromIsWife
                ? 'var(--color-spouse)'
                : (fromPerson.gender === 'M'
                    ? 'var(--color-male)'
                    : (fromPerson.gender === 'F' ? 'var(--color-female)' : 'var(--color-unknown)'));
            window.FamilyGraph.applyAvatar(av, fromPerson, fromPerson.image);

            const text = document.createElement('div');
            text.className = 'dock-text';
            const hopCount = Math.max(0, result.hops.length - 1);

            const title = document.createElement('div');
            title.className = 'dock-title';
            title.textContent = `${window.FamilyGraph.displayName(fromPerson, true)} → ${window.FamilyGraph.displayName(toPerson, true)}`;

            const sub = document.createElement('div');
            sub.className = 'dock-sub';
            sub.textContent = hopCount === 0
                ? 'Same person selected'
                : `Path · ${hopCount} ${hopCount === 1 ? 'step' : 'steps'}`;
            text.appendChild(title);
            text.appendChild(sub);

            const actions = document.createElement('div');
            actions.className = 'dock-actions';

            const frameBtn = document.createElement('button');
            frameBtn.type = 'button';
            frameBtn.className = 'btn btn-sm btn-accent';
            frameBtn.innerHTML = '<svg class="icon" viewBox="0 0 24 24"><path d="M4 9V5a1 1 0 0 1 1-1h4M20 9V5a1 1 0 0 0-1-1h-4M4 15v4a1 1 0 0 0 1 1h4M20 15v4a1 1 0 0 1-1 1h-4"/></svg><span>Frame</span>';
            frameBtn.addEventListener('click', () => frameVNodeSet(result.vnodeIds, true));

            const linkBtn = document.createElement('button');
            linkBtn.type = 'button';
            linkBtn.className = 'btn-icon-circle';
            linkBtn.title = 'View connection steps';
            linkBtn.innerHTML = '<svg class="icon" viewBox="0 0 24 24"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>';
            linkBtn.addEventListener('click', () => {
                if (onOpenLink) onOpenLink(fromPerson.id, toPerson.id);
            });

            actions.appendChild(frameBtn);
            actions.appendChild(linkBtn);
            dockEl.appendChild(av);
            dockEl.appendChild(text);
            dockEl.appendChild(actions);
            dockEl.classList.remove('is-hidden');
        }

        function selectPerson(personId, options = {}) {
            const { frame = false, updateHash = true, viaPlaceholder = null } = options;
            const sel = graph.getSelectionGraph(personId);
            if (!sel) return;

            resetHighlightClasses();
            world.classList.add('has-selection');

            sel.redNodes.forEach(vId => {
                const el = blockEls.get(vId);
                if (el) el.classList.add('is-red');
            });
            sel.yellowNodes.forEach(vId => {
                const el = blockEls.get(vId);
                if (el) el.classList.add('is-yellow');
            });
            sel.focusVNodes.forEach(vId => {
                const el = blockEls.get(vId);
                if (el) el.classList.add('is-focus');
            });

            // Paint red edges then yellow edges on top so yellow always wins visually
            sel.redEdges.forEach(eId => {
                const g = edgeEls.get(eId);
                if (g) {
                    g.classList.add('is-red');
                    edgesSvg.appendChild(g);
                }
            });
            sel.yellowEdges.forEach(eId => {
                const g = edgeEls.get(eId);
                if (g) {
                    g.classList.add('is-yellow');
                    edgesSvg.appendChild(g);
                }
            });

            const person = graph.byPersonId.get(personId);
            activeSelection = { mode: 'person', personId, sel, viaPlaceholder };
            renderPersonDock(person, sel, viaPlaceholder);

            if (frame) frameVNodeSet(sel.highlightedVNodes, true);
            if (updateHash && onSelectionChange) {
                onSelectionChange({ mode: 'person', personId });
            }
        }

        function highlightPath(fromId, toId, updateHash = true, animateFrame = true) {
            const result = graph.findShortestPath(fromId, toId);
            if (!result) return false;

            resetHighlightClasses();
            world.classList.add('has-selection');

            result.vnodeIds.forEach(vId => {
                const el = blockEls.get(vId);
                if (el) el.classList.add('is-path');
            });
            (graph.vnodesByPerson.get(fromId) || []).forEach(vId => blockEls.get(vId)?.classList.add('is-focus'));
            (graph.vnodesByPerson.get(toId) || []).forEach(vId => blockEls.get(vId)?.classList.add('is-focus'));

            result.edgeIds.forEach(eId => {
                const g = edgeEls.get(eId);
                if (g) {
                    g.classList.add('is-path');
                    edgesSvg.appendChild(g);
                }
            });

            const fromPerson = graph.byPersonId.get(fromId);
            const toPerson = graph.byPersonId.get(toId);
            activeSelection = { mode: 'path', fromId, toId, result };
            renderPathDock(fromPerson, toPerson, result);
            if (animateFrame) frameVNodeSet(result.vnodeIds, true);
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
            dockEl.classList.remove('is-ph-daughter', 'is-ph-wife');
            if (updateHash && onSelectionChange) onSelectionChange(null);
        }

        // --------------------------------------------------------------------
        // Drag & Drop Overlay Eligibility & Execution
        // --------------------------------------------------------------------
        function getPillZoneEligibility(draggedItem) {
            if (!activeSelection || activeSelection.mode !== 'person') return null;
            const targetId = activeSelection.personId;
            const target = graph.byPersonId.get(targetId);
            if (!target) return null;

            const midLabel = target.gender === 'M' ? 'Wife' : (target.gender === 'F' ? 'Husband' : 'Spouse');
            const res = {
                targetId,
                labels: ['Parent', midLabel, 'Child'],
                enabled: [false, false, false],
                reasons: ['', '', '']
            };

            if (draggedItem.source === 'new-person') {
                const parentAvail = store.getParentSlotAvailability(targetId);
                res.enabled[0] = parentAvail.canAdd;
                if (parentAvail.mode === 'father') {
                    res.labels[0] = 'Father';
                    res.reasons[0] = '';
                } else if (parentAvail.mode === 'mother') {
                    res.labels[0] = 'Mother';
                    res.reasons[0] = '';
                } else if (parentAvail.mode === 'both') {
                    res.labels[0] = 'Parents';
                    res.reasons[0] = '';
                } else {
                    res.labels[0] = 'Parent';
                    res.reasons[0] = parentAvail.reason || 'No parent slot available.';
                }
                res.enabled[1] = !!target.gender;
                res.reasons[1] = target.gender ? '' : 'Set gender before adding a spouse.';
                res.enabled[2] = !!target.gender;
                res.reasons[2] = target.gender ? '' : 'Cannot add children to a person with unknown gender.';
                return res;
            }

            if (draggedItem.source !== 'block') return null;
            const dragId = draggedItem.node.personId;
            const dragged = graph.byPersonId.get(dragId);
            if (!dragged || dragId === targetId) {
                res.reasons = ['Same person', 'Same person', 'Same person'];
                return res;
            }

            const alreadySpouses = [...graph.marriages.values()].some(
                m => (m.husbandId === targetId && m.wifeId === dragId) || (m.husbandId === dragId && m.wifeId === targetId)
            );
            const targetParentM = graph.parentMarriageOf.get(targetId);
            const dragParentM = graph.parentMarriageOf.get(dragId);

            // Parent zone: dragged becomes parent of target
            if (!dragged.gender) {
                res.reasons[0] = 'Cannot add people without known gender as parents.';
            } else if (store.isAncestor(targetId, dragId)) {
                res.reasons[0] = 'Would create a circular parent-child link.';
            } else if (alreadySpouses) {
                res.reasons[0] = 'Spouses cannot be parent and child.';
            } else if (targetParentM && (graph.marriages.get(targetParentM).husbandId === dragId || graph.marriages.get(targetParentM).wifeId === dragId)) {
                res.reasons[0] = 'Already a parent.';
            } else {
                res.enabled[0] = true;
            }

            // Spouse zone: marry target & dragged
            if (!target.gender && !dragged.gender) {
                res.reasons[1] = 'Cannot marry two people with unknown gender.';
            } else if (target.gender && dragged.gender && target.gender === dragged.gender) {
                res.reasons[1] = 'Same-gender marriage is not supported.';
            } else if (alreadySpouses) {
                res.reasons[1] = 'Already connected as spouses.';
            } else if (store.isAncestor(targetId, dragId) || store.isAncestor(dragId, targetId)) {
                res.reasons[1] = 'Cannot marry direct ancestors and descendants.';
            } else {
                res.enabled[1] = true;
            }

            // Child zone: dragged becomes child of target
            if (!target.gender) {
                res.reasons[2] = 'Cannot drop children on a person without known gender.';
            } else if (store.isAncestor(dragId, targetId)) {
                res.reasons[2] = 'Would create a circular parent-child link.';
            } else if (alreadySpouses) {
                res.reasons[2] = 'Spouses cannot be parent and child.';
            } else if (dragParentM && (graph.marriages.get(dragParentM).husbandId === targetId || graph.marriages.get(dragParentM).wifeId === targetId)) {
                res.reasons[2] = 'Already a child.';
            } else {
                res.enabled[2] = true;
            }

            return res;
        }

        function isTrashEligible(draggedItem) {
            if (draggedItem.source === 'edge') {
                const edge = draggedItem.edge;
                if (!edge.deletable) return { ok: false, reason: 'This connection line cannot be deleted directly.' };
                if (edge.kind === 'spouse') {
                    const m = graph.marriages.get(edge.marriageId);
                    if (m && (m.children || []).length > 0) {
                        return { ok: false, reason: 'Cannot delete while they have children together.' };
                    }
                }
                return { ok: true, reason: '' };
            }
            if (draggedItem.source === 'block') {
                const node = draggedItem.node;
                if (node.kind === 'daughter-ph') return { ok: true, reason: '' };
                if (node.kind === 'wife-ph') {
                    const m = graph.marriages.get(node.marriageId);
                    if (m && (m.children || []).length > 0) {
                        return { ok: false, reason: 'Cannot remove remarried wife placeholder while she has children here.' };
                    }
                    return { ok: true, reason: '' };
                }
                if (store.hasChildren(node.personId)) {
                    return { ok: false, reason: 'Parents cannot be deleted while they have children.' };
                }
                return { ok: true, reason: '' };
            }
            return { ok: false, reason: '' };
        }

        function showDockOverlay(elig) {
            removeDockOverlay();
            if (!elig) return;
            dockOverlayEl = document.createElement('div');
            dockOverlayEl.className = 'dock-drop-overlay';
            ['parent', 'spouse', 'child'].forEach((zone, idx) => {
                const z = document.createElement('div');
                z.className = 'dock-drop-zone' + (elig.enabled[idx] ? '' : ' is-disabled');
                z.dataset.zone = zone;
                z.textContent = elig.labels[idx];
                if (!elig.enabled[idx] && elig.reasons[idx]) {
                    z.title = elig.reasons[idx];
                }
                dockOverlayEl.appendChild(z);
            });
            dockEl.appendChild(dockOverlayEl);
        }

        function removeDockOverlay() {
            if (dockOverlayEl) {
                dockOverlayEl.remove();
                dockOverlayEl = null;
            }
        }

        function showPhantomLanes(visible, highlightGen = null) {
            laneEls.forEach((el, gen) => {
                const isPhantom = el.classList.contains('is-phantom');
                if (isPhantom) {
                    el.classList.toggle('is-visible', visible);
                }
                el.classList.toggle('is-drop-zone', visible);
                el.classList.toggle('is-drop-active', visible && highlightGen === gen);
            });
            world.querySelectorAll('.gen-header.is-phantom').forEach(h => {
                h.classList.toggle('is-visible', visible);
            });
        }

        function setReorderIndicator(x, y, width) {
            if (!reorderIndicatorEl) {
                reorderIndicatorEl = document.createElement('div');
                reorderIndicatorEl.className = 'reorder-indicator';
                world.appendChild(reorderIndicatorEl);
            }
            reorderIndicatorEl.style.left = `${x}px`;
            reorderIndicatorEl.style.top = `${y - 1.5}px`;
            reorderIndicatorEl.style.width = `${width}px`;
        }

        function clearReorderIndicator() {
            if (reorderIndicatorEl) {
                reorderIndicatorEl.remove();
                reorderIndicatorEl = null;
            }
        }

        function computeReorderTarget(node, clientX, clientY) {
            const wp = screenToWorld(clientX, clientY);
            const blockW = graph.BLOCK_W;

            // 1. Sibling reorder (strictly same mother/marriage, clamps top/bottom!)
            if (node.parentMarriageId) {
                const entries = graph.siblingDomains.get(node.parentMarriageId) || [];
                if (entries.length > 1) {
                    const x0 = node.x;
                    if (wp.x >= x0 - 54 && wp.x <= x0 + blockW + 54) {
                        let insertIdx = entries.length;
                        let lineY = entries[entries.length - 1].y + entries[entries.length - 1].h;
                        for (let i = 0; i < entries.length; i++) {
                            if (wp.y < entries[i].centerY) {
                                insertIdx = i;
                                lineY = entries[i].y;
                                break;
                            }
                        }
                        return { type: 'sibling', marriageId: node.parentMarriageId, childId: node.personId, insertIdx, x: x0, y: lineY, w: blockW };
                    }
                }
            }

            // 2. Wife reorder (strictly same husband, clamps top/bottom!)
            if (node.subCol === 'right' && node.husbandId && node.marriageId) {
                const entries = graph.wifeDomains.get(node.husbandId) || [];
                if (entries.length > 1) {
                    const x0 = node.x;
                    if (wp.x >= x0 - 54 && wp.x <= x0 + blockW + 54) {
                        let insertIdx = entries.length;
                        let lineY = entries[entries.length - 1].y + entries[entries.length - 1].h;
                        for (let i = 0; i < entries.length; i++) {
                            if (wp.y < entries[i].centerY) {
                                insertIdx = i;
                                lineY = entries[i].y;
                                break;
                            }
                        }
                        return { type: 'wife', husbandId: node.husbandId, marriageId: node.marriageId, insertIdx, x: x0, y: lineY, w: blockW };
                    }
                }
            }

            // 3. Branch head reorder (vertical only, preserves generation column!)
            if (node.kind === 'person' && node.isBranchHead && graph.branchDomains.length > 1) {
                const entries = graph.branchDomains;
                let insertIdx = entries.length;
                let lineY = entries[entries.length - 1].y + entries[entries.length - 1].h + 10;
                for (let i = 0; i < entries.length; i++) {
                    if (wp.y < entries[i].y + entries[i].h / 2) {
                        insertIdx = i;
                        lineY = entries[i].y - 10;
                        break;
                    }
                }
                return { type: 'branch', rootId: node.personId, insertIdx, x: 24, y: lineY, w: graph.worldWidth - 48 };
            }

            return null;
        }

        function findGenLaneAt(clientX) {
            const wp = screenToWorld(clientX, 0);
            const all = [...graph.phantomLanes, ...graph.lanes];
            for (const lane of all) {
                if (wp.x >= lane.x && wp.x <= lane.x + lane.width) {
                    return lane.gen;
                }
            }
            return null;
        }

        function startNewPersonDrag(clientX, clientY) {
            closeInlinePlaceholderEditor();
            hidePreview();
            const ghost = document.createElement('div');
            ghost.className = 'drag-ghost-card';
            ghost.textContent = '+ New Person';
            ghostLayer.innerHTML = '';
            ghostLayer.appendChild(ghost);
            ghost.style.left = `${clientX - 76}px`;
            ghost.style.top = `${clientY - 24}px`;

            const item = { source: 'new-person', ghost, startX: clientX, startY: clientY };
            item.pillElig = getPillZoneEligibility(item);
            dragState = item;

            if (item.pillElig) showDockOverlay(item.pillElig);
            showPhantomLanes(true, null);
            updateDrag(clientX, clientY);
        }

        function startBlockDrag(node, startX, startY, clientX, clientY) {
            closeInlinePlaceholderEditor();
            const el = blockEls.get(node.id);
            if (el) el.classList.add('is-dragging');

            const ghost = document.createElement('div');
            ghost.className = 'drag-ghost-card';
            if (node.kind === 'daughter-ph' || node.kind === 'wife-ph') {
                ghost.textContent = node.placeholderText;
            } else if (node.person.isAnon) {
                ghost.textContent = '(Anonymous)';
            } else {
                ghost.textContent = window.FamilyGraph.displayName(node.person, true);
            }
            ghostLayer.innerHTML = '';
            ghostLayer.appendChild(ghost);

            const item = {
                source: 'block',
                node,
                el,
                ghost,
                startX,
                startY,
                canMoveGen: node.kind === 'person' && store.isUnlinked(node.personId),
                canDropLink: !node.person.isAnon
            };
            item.pillElig = getPillZoneEligibility(item);
            item.trashElig = isTrashEligible(item);
            dragState = item;

            if (item.pillElig) showDockOverlay(item.pillElig);
            if (item.canMoveGen) showPhantomLanes(true, null);

            trashBtn.classList.toggle('is-drop-ready', item.trashElig.ok);
            trashBtn.classList.toggle('is-drop-disabled', !item.trashElig.ok);
            findLinkNavBtn.classList.toggle('is-drop-disabled', !item.canDropLink);

            updateDrag(clientX, clientY);
        }

        function startEdgeDrag(edge, edgeGroupEl, pathD, startX, startY, clientX, clientY) {
            closeInlinePlaceholderEditor();
            edgeGroupEl.classList.add('is-drag-source');

            // Create ghost SVG copy of the line offset by cursor delta (original stays yellow!)
            const svg = svgEl('svg', { class: 'drag-ghost-svg' });
            const g = svgEl('g');
            const p = svgEl('path', {
                d: pathD,
                fill: 'none',
                stroke: 'var(--color-focus)',
                'stroke-width': '3',
                'stroke-dasharray': edge.dashed ? '6 4' : 'none',
                opacity: '0.88'
            });
            g.appendChild(p);
            svg.appendChild(g);
            ghostLayer.innerHTML = '';
            ghostLayer.appendChild(svg);

            const item = { source: 'edge', edge, edgeGroupEl, ghostG: g, startX, startY };
            item.trashElig = isTrashEligible(item);
            dragState = item;

            trashBtn.classList.toggle('is-drop-ready', item.trashElig.ok);
            trashBtn.classList.toggle('is-drop-disabled', !item.trashElig.ok);
            updateDrag(clientX, clientY);
        }

        function updateDrag(clientX, clientY) {
            if (!dragState) return;
            clearReorderIndicator();

            // Move ghost
            if (dragState.source === 'edge') {
                const dx = clientX - dragState.startX;
                const dy = clientY - dragState.startY;
                dragState.ghostG.setAttribute(
                    'transform',
                    `translate(${(tx + dx).toFixed(1)}, ${(ty + dy).toFixed(1)}) scale(${scale.toFixed(4)})`
                );
            } else {
                dragState.ghost.style.left = `${clientX - 76}px`;
                dragState.ghost.style.top = `${clientY - 24}px`;
            }

            // Trash highlight
            const overTrash = isInsideRect(clientX, clientY, trashBtn);
            trashBtn.classList.toggle('is-drop-active', overTrash && dragState.trashElig?.ok);

            // Find Link nav highlight
            const overLinkNav = dragState.source === 'block' && isInsideRect(clientX, clientY, findLinkNavBtn);
            findLinkNavBtn.classList.toggle('is-drop-ready', overLinkNav && dragState.canDropLink);

            // Pill-bar overlay highlight
            let activeZone = null;
            if (dockOverlayEl) {
                dockOverlayEl.querySelectorAll('.dock-drop-zone').forEach(z => {
                    const inside = isInsideRect(clientX, clientY, z);
                    z.classList.toggle('is-active', inside && !z.classList.contains('is-disabled'));
                    if (inside) activeZone = z.dataset.zone;
                });
            }

            // Generation lane highlight for new-person or unlinked single person
            const overUI = overTrash || overLinkNav || !!activeZone;
            if ((dragState.source === 'new-person' || dragState.canMoveGen) && !overUI) {
                const gen = findGenLaneAt(clientX);
                showPhantomLanes(true, gen);
            } else if (dragState.source === 'new-person' || dragState.canMoveGen) {
                showPhantomLanes(true, null);
            }

            // Reorder indicator for existing blocks
            if (dragState.source === 'block' && !overUI && Math.abs(clientY - dragState.startY) >= 12) {
                const target = computeReorderTarget(dragState.node, clientX, clientY);
                if (target) {
                    setReorderIndicator(target.x, target.y, target.w);
                }
            }
        }

        function cleanupDragUI() {
            if (!dragState) return;
            if (dragState.el) dragState.el.classList.remove('is-dragging');
            if (dragState.edgeGroupEl) dragState.edgeGroupEl.classList.remove('is-drag-source');
            ghostLayer.innerHTML = '';
            removeDockOverlay();
            clearReorderIndicator();
            showPhantomLanes(false, null);
            trashBtn.classList.remove('is-drop-ready', 'is-drop-active', 'is-drop-disabled');
            findLinkNavBtn.classList.remove('is-drop-ready', 'is-drop-disabled');
            dragState = null;
        }

        function finishDrag(clientX, clientY) {
            const st = dragState;
            if (!st) return;
            cleanupDragUI();

            // 1. Check Find Link nav button drop
            if (st.source === 'block' && isInsideRect(clientX, clientY, findLinkNavBtn)) {
                if (!st.canDropLink) {
                    toast('Anonymous people cannot be dropped onto Find Link.', 'error');
                    return;
                }
                if (onOpenLink) onOpenLink(st.node.personId, null);
                return;
            }

            // 2. Check Trash drop
            if (isInsideRect(clientX, clientY, trashBtn)) {
                handleTrashDrop(st);
                return;
            }

            // 3. Check Pill-Bar 3-zone overlay drop
            if (st.pillElig && !dockEl.classList.contains('is-hidden')) {
                const r = dockEl.getBoundingClientRect();
                if (clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom) {
                    const frac = (clientX - r.left) / Math.max(1, r.width);
                    const zoneIdx = frac < 0.333 ? 0 : (frac < 0.666 ? 1 : 2);
                    const zone = ['parent', 'spouse', 'child'][zoneIdx];
                    if (!st.pillElig.enabled[zoneIdx]) {
                        toast(st.pillElig.reasons[zoneIdx] || 'Drop not allowed here.', 'error');
                        return;
                    }
                    handlePillZoneDrop(st, st.pillElig.targetId, zone);
                    return;
                }
            }

            // 4. New person dropped on generation column (incl. phantom columns!)
            if (st.source === 'new-person') {
                const gen = findGenLaneAt(clientX);
                if (gen === null) return;
                const res = store.addStandalonePerson(gen, graph.personGen);
                if (res.ok) toast('Added anonymous person. Click it to edit.', 'ok');
                return;
            }

            // 5. Block reorder OR unlinked cross-generation move
            if (st.source === 'block') {
                const dy = Math.abs(clientY - st.startY);
                const dx = Math.abs(clientX - st.startX);
                if (dy >= 12) {
                    const target = computeReorderTarget(st.node, clientX, clientY);
                    if (target) {
                        if (target.type === 'sibling') {
                            store.reorderSiblings(target.marriageId, target.childId, target.insertIdx);
                            return;
                        }
                        if (target.type === 'wife') {
                            store.reorderWives(target.husbandId, target.marriageId, target.insertIdx);
                            return;
                        }
                        if (target.type === 'branch') {
                            store.reorderBranch(target.rootId, target.insertIdx);
                            return;
                        }
                    }
                }
                if (st.canMoveGen && dx >= 18) {
                    const gen = findGenLaneAt(clientX);
                    if (gen !== null && gen !== st.node.gen) {
                        store.moveUnlinkedPersonToGen(st.node.personId, gen, graph.personGen);
                        return;
                    }
                }
            }
            // Otherwise snap back (no-op)!
        }

        function handleTrashDrop(st) {
            if (st.source === 'edge') {
                const edge = st.edge;
                if (!edge.deletable) return;
                if (edge.kind === 'child') {
                    const childGen = graph.personGen.get(edge.childId) || 0;
                    const res = store.deleteChildLink(edge.childId, childGen);
                    if (!res.ok) showErrorModal('Cannot Delete Link', res.error);
                    return;
                }
                if (edge.kind === 'spouse') {
                    const hGen = graph.personGen.get(edge.husbandId) || 0;
                    const res = store.deleteMarriage(edge.marriageId, hGen);
                    if (!res.ok) showErrorModal('Cannot Delete Spouse Link', res.error);
                    return;
                }
                return;
            }

            if (st.source === 'block') {
                const node = st.node;
                if (node.kind === 'daughter-ph') {
                    const res = store.deleteDaughterPlaceholder(node.personId);
                    if (!res.ok) showErrorModal('Cannot Remove Footprint', res.error);
                    return;
                }
                if (node.kind === 'wife-ph') {
                    const m = graph.marriages.get(node.marriageId);
                    const hGen = m ? (graph.personGen.get(m.husbandId) || 0) : 0;
                    const res = store.deleteMarriage(node.marriageId, hGen);
                    if (!res.ok) showErrorModal('Cannot Remove Placeholder', res.error);
                    return;
                }
                const pGen = graph.personGen.get(node.personId) || 0;
                const res = store.deletePerson(node.personId, pGen);
                if (!res.ok) {
                    showErrorModal('Cannot Delete Person', res.error);
                } else if (activeSelection && activeSelection.personId === node.personId) {
                    clearSelection(true);
                }
            }
        }

        function handlePillZoneDrop(st, targetId, zone) {
            if (zone === 'parent' && st.source === 'new-person') {
                const res = store.addNewParents(targetId);
                if (!res.ok) {
                    showErrorModal('Cannot Add Parent', res.error);
                    return;
                }
                if ((res.mode === 'father' || res.mode === 'mother') && res.slotPersonId) {
                    openEditDialog(res.slotPersonId);
                    return;
                }
                toast('Added father and mother.', 'success');
                return;
            }

            if (zone === 'spouse') {
                const dragId = st.source === 'new-person' ? '__NEW__' : st.node.personId;
                const opts = {};
                if (st.source === 'new-person') {
                    const target = graph.byPersonId.get(targetId);
                    if (target && target.gender === 'F') {
                        const existingMarriages = store.getWifeMarriages(targetId);
                        let husbandBranchPlacement = 'below';
                        if (existingMarriages.length === 0) {
                            const targetVNode = graph.vnodes.get(`person:${targetId}`);
                            if (targetVNode && graph.branchDomains.length) {
                                const estNewH = targetVNode.h || 48;
                                const branchGap = 26;
                                const curCenterY = targetVNode.y + estNewH / 2;
                                let bd = graph.branchDomains.find(
                                    d => targetVNode.y >= d.y - 1 && targetVNode.y <= d.y + d.h + 1
                                );
                                if (!bd) {
                                    bd = graph.branchDomains.reduce((best, d) =>
                                        Math.abs(d.centerY - curCenterY) < Math.abs(best.centerY - curCenterY) ? d : best
                                    );
                                }
                                const aboveCenterY = bd.y + estNewH / 2;
                                const belowCenterY = bd.y + bd.h + branchGap + estNewH / 2;
                                husbandBranchPlacement =
                                    Math.abs(aboveCenterY - curCenterY) <= Math.abs(belowCenterY - curCenterY)
                                        ? 'above'
                                        : 'below';
                            }
                        }
                        opts.husbandBranchPlacement = husbandBranchPlacement;
                    }
                }
                const res = store.connectSpouses(targetId, dragId, opts);
                if (!res.ok) showErrorModal('Cannot Add Spouse', res.error);
                return;
            }

            // Parent or Child connection with Replace Confirmation & Other-Parent Pill Selector!
            const childId = zone === 'parent'
                ? targetId
                : (st.source === 'new-person' ? '__NEW__' : st.node.personId);
            const primaryParentId = zone === 'parent'
                ? st.node.personId
                : targetId;

            const primaryPerson = graph.byPersonId.get(primaryParentId);
            if (!primaryPerson || !primaryPerson.gender) {
                showErrorModal('Gender Required', 'Cannot assign a parent whose gender is unknown.');
                return;
            }

            const proceedToOtherParent = () => {
                const info = store.getOtherParentCandidates({
                    childId: childId === '__NEW__' ? null : childId,
                    primaryParentId
                });
                const parentGen = graph.personGen.get(primaryParentId) || 0;

                // If ONLY "+ New Father/Mother" exists, do NOT prompt — just do it!
                if (info.candidates.length === 1 && info.candidates[0].id === '__NEW__') {
                    const res = store.connectParentChild(childId, primaryParentId, '__NEW__', parentGen);
                    if (!res.ok) showErrorModal('Cannot Connect', res.error);
                    return;
                }

                openOtherParentPicker(info, primaryPerson, (chosenOtherId) => {
                    const res = store.connectParentChild(childId, primaryParentId, chosenOtherId, parentGen);
                    if (!res.ok) showErrorModal('Cannot Connect', res.error);
                });
            };

            // Check if same-gender parent already exists on child!
            if (childId !== '__NEW__') {
                const pmId = graph.parentMarriageOf.get(childId);
                if (pmId) {
                    const pm = graph.marriages.get(pmId);
                    const oldSameId = primaryPerson.gender === 'M' ? pm.husbandId : pm.wifeId;
                    if (oldSameId && oldSameId !== primaryParentId) {
                        const oldSamePerson = graph.byPersonId.get(oldSameId);
                        openReplaceParentConfirm(oldSamePerson, primaryPerson, proceedToOtherParent);
                        return;
                    }
                }
            }

            proceedToOtherParent();
        }

        // --------------------------------------------------------------------
        // Replace Same-Gender Parent Confirmation Popup
        // --------------------------------------------------------------------
        function buildMiniChip(person) {
            const chip = document.createElement('div');
            chip.className = `replace-chip gender-${window.FamilyGraph.genderClass(person.gender)}`;
            const av = document.createElement('div');
            av.className = 'avatar-box';
            window.FamilyGraph.applyAvatar(av, person, person.image || '');
            const lbl = document.createElement('span');
            lbl.textContent = window.FamilyGraph.displayName(person, true) || '(Anonymous)';
            chip.appendChild(av);
            chip.appendChild(lbl);
            return chip;
        }

        function openReplaceParentConfirm(oldParent, newParent, onConfirm) {
            hidePreview();
            closeModal();
            modalRoot.innerHTML = '';

            const card = document.createElement('div');
            card.className = 'modal-card';

            const title = document.createElement('h3');
            title.className = 'modal-title';
            title.textContent = `Replace existing ${newParent.gender === 'M' ? 'father' : 'mother'}?`;

            const row = document.createElement('div');
            row.className = 'replace-preview';
            row.appendChild(buildMiniChip(oldParent));
            const arrow = document.createElement('span');
            arrow.textContent = '→';
            arrow.style.fontSize = '20px';
            arrow.style.fontWeight = '700';
            row.appendChild(arrow);
            row.appendChild(buildMiniChip(newParent));

            const actions = document.createElement('div');
            actions.className = 'modal-actions';
            const cancelBtn = document.createElement('button');
            cancelBtn.type = 'button';
            cancelBtn.className = 'btn';
            cancelBtn.textContent = 'Cancel';
            cancelBtn.addEventListener('click', closeModal);

            const replaceBtn = document.createElement('button');
            replaceBtn.type = 'button';
            replaceBtn.className = 'btn btn-accent';
            replaceBtn.textContent = 'Replace';
            replaceBtn.addEventListener('click', () => {
                closeModal();
                onConfirm();
            });

            actions.appendChild(cancelBtn);
            actions.appendChild(replaceBtn);
            card.appendChild(title);
            card.appendChild(row);
            card.appendChild(actions);
            modalRoot.appendChild(card);
            modalRoot.classList.remove('hidden');

            const onKey = (e) => {
                if (e.key === 'Escape') { e.preventDefault(); closeModal(); }
                else if (e.key === 'Enter') { e.preventDefault(); closeModal(); onConfirm(); }
            };
            window.addEventListener('keydown', onKey);
            modalKeyCleanup = () => window.removeEventListener('keydown', onKey);
            replaceBtn.focus();
        }

        // --------------------------------------------------------------------
        // Pill-Shaped Other-Gender Parent Selector (Arrow keys + Enter + Esc)
        // --------------------------------------------------------------------
        function openOtherParentPicker(info, primaryPerson, onChoose) {
            hidePreview();
            closeModal();
            modalRoot.innerHTML = '';

            const card = document.createElement('div');
            card.className = 'modal-card is-pill';

            const title = document.createElement('h3');
            title.className = 'modal-title';
            title.style.textAlign = 'center';
            title.textContent = `Select ${info.otherGender === 'M' ? 'Father' : 'Mother'} with ${window.FamilyGraph.displayName(primaryPerson, true) || '(Anonymous)'}`;

            const list = document.createElement('div');
            list.className = 'other-parent-list';

            let selectedIdx = Math.max(0, info.candidates.findIndex(c => c.id === info.defaultId));
            const pillEls = [];

            const updateSelected = (idx) => {
                selectedIdx = (idx + pillEls.length) % pillEls.length;
                pillEls.forEach((el, i) => el.classList.toggle('is-selected', i === selectedIdx));
            };

            info.candidates.forEach((cand, idx) => {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'parent-choice-pill' + (cand.id === '__NEW__' ? ' is-new' : '');

                if (cand.person) {
                    const av = document.createElement('div');
                    av.className = 'avatar-box';
                    window.FamilyGraph.applyAvatar(av, cand.person, graph.byPersonId.get(cand.person.id)?.image || '');
                    btn.appendChild(av);

                    const span = document.createElement('span');
                    span.textContent = window.FamilyGraph.displayName(cand.person, true) || '(Anonymous)';
                    btn.appendChild(span);

                    if (cand.reason) {
                        const sub = document.createElement('span');
                        sub.className = 'parent-choice-sub';
                        sub.textContent = `(${cand.reason})`;
                        btn.appendChild(sub);
                    }
                } else {
                    btn.textContent = `+ ${cand.label}`;
                }

                btn.addEventListener('mouseenter', () => updateSelected(idx));
                btn.addEventListener('click', () => {
                    closeModal();
                    onChoose(cand.id);
                });
                pillEls.push(btn);
                list.appendChild(btn);
            });

            updateSelected(selectedIdx);

            const actions = document.createElement('div');
            actions.className = 'modal-actions';
            actions.style.justifyContent = 'center';
            const cancelBtn = document.createElement('button');
            cancelBtn.type = 'button';
            cancelBtn.className = 'btn btn-sm';
            cancelBtn.textContent = 'Cancel (Esc)';
            cancelBtn.addEventListener('click', closeModal);

            const okBtn = document.createElement('button');
            okBtn.type = 'button';
            okBtn.className = 'btn btn-sm btn-accent';
            okBtn.textContent = 'Select (Enter)';
            okBtn.addEventListener('click', () => {
                const chosen = info.candidates[selectedIdx];
                closeModal();
                onChoose(chosen.id);
            });

            actions.appendChild(cancelBtn);
            actions.appendChild(okBtn);
            card.appendChild(title);
            card.appendChild(list);
            card.appendChild(actions);
            modalRoot.appendChild(card);
            modalRoot.classList.remove('hidden');

            const onKey = (e) => {
                if (e.key === 'Escape') { e.preventDefault(); closeModal(); }
                else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); updateSelected(selectedIdx + 1); }
                else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { e.preventDefault(); updateSelected(selectedIdx - 1); }
                else if (e.key === 'Enter') {
                    e.preventDefault();
                    const chosen = info.candidates[selectedIdx];
                    closeModal();
                    onChoose(chosen.id);
                }
            };
            window.addEventListener('keydown', onKey);
            modalKeyCleanup = () => window.removeEventListener('keydown', onKey);
        }

        // --------------------------------------------------------------------
        // Editing Dialog (Name, Nick, Avatar Drag/Drop/Paste/Remove, Angled
        // Medicine-Pill M/F Toggle, Birth–Expiry with 'X', Branch Name)
        // --------------------------------------------------------------------
        async function applyClipboardOrFileImage(personId, fileOrBlob) {
            try {
                const dataUrl = await window.FamilyStore.processImageToJpegDataUrl(fileOrBlob, 480);
                await store.applyImageChange(personId, dataUrl);
                toast('Avatar updated (resized to max 480px JPG).', 'ok');
                return dataUrl;
            } catch (err) {
                toast(`Avatar error: ${err.message}`, 'error');
                return null;
            }
        }

        function openEditDialog(personId) {
            hidePreview();
            const db = store.getDb();
            const raw = db.people[personId];
            if (!raw) return;

            closeModal();
            openModalPersonId = personId;
            modalRoot.innerHTML = '';

            const genderLocked = store.getMarriagesOf(personId).length > 0 || store.hasChildren(personId);
            const branchObj = db.branches.find(b => b.rootId === personId) || null;
            const myMarriages = store.getMarriagesOf(personId).map(mid => db.marriages[mid]).filter(Boolean);

            let selectedGender = raw.gender;

            const card = document.createElement('div');
            card.className = 'modal-card is-edit';

            const title = document.createElement('h3');
            title.className = 'modal-title';
            title.textContent = window.FamilyGraph.isAnonymous(raw) ? 'Edit Anonymous Person' : 'Edit Person';

            const layout = document.createElement('div');
            layout.className = 'edit-layout';

            // Avatar Column
            const avCol = document.createElement('div');
            avCol.className = 'edit-avatar-col';
            const avDrop = document.createElement('div');
            avDrop.className = 'edit-avatar-drop';
            const avBox = document.createElement('div');
            avBox.className = 'avatar-box';
            const currentImg = store.getImageUrl(personId);
            window.FamilyGraph.applyAvatar(avBox, raw, currentImg);
            avDrop.appendChild(avBox);

            const fileInput = document.createElement('input');
            fileInput.type = 'file';
            fileInput.accept = 'image/*';
            fileInput.className = 'hidden';

            const refreshEditAvatar = (overrideUrl) => {
                window.FamilyGraph.applyAvatar(avBox, { ...raw, gender: selectedGender }, overrideUrl);
            };

            const handleFile = async (file) => {
                if (!file || !file.type.startsWith('image/')) return;
                const dataUrl = await applyClipboardOrFileImage(personId, file);
                if (dataUrl) {
                    refreshEditAvatar(dataUrl);
                    removeAvBtn.disabled = false;
                }
            };

            avDrop.addEventListener('click', () => fileInput.click());
            fileInput.addEventListener('change', () => {
                if (fileInput.files && fileInput.files[0]) handleFile(fileInput.files[0]);
            });
            avDrop.addEventListener('dragover', (e) => {
                e.preventDefault();
                avDrop.classList.add('is-drag-over');
            });
            avDrop.addEventListener('dragleave', () => avDrop.classList.remove('is-drag-over'));
            avDrop.addEventListener('drop', (e) => {
                e.preventDefault();
                avDrop.classList.remove('is-drag-over');
                const file = e.dataTransfer?.files?.[0];
                if (file) handleFile(file);
            });

            const removeAvBtn = document.createElement('button');
            removeAvBtn.type = 'button';
            removeAvBtn.className = 'btn btn-sm';
            removeAvBtn.textContent = 'Remove Avatar';
            removeAvBtn.disabled = !currentImg && !store.hasImage(personId);
            removeAvBtn.addEventListener('click', async () => {
                try {
                    await store.applyImageChange(personId, null);
                    refreshEditAvatar('');
                    removeAvBtn.disabled = true;
                    toast('Avatar removed.', 'ok');
                } catch (err) {
                    toast(`Remove failed: ${err.message}`, 'error');
                }
            });

            const avHint = document.createElement('div');
            avHint.className = 'edit-avatar-hint';
            avHint.textContent = 'Click, drop image, or ⌘V paste';

            avCol.appendChild(avDrop);
            avCol.appendChild(fileInput);
            avCol.appendChild(avHint);
            avCol.appendChild(removeAvBtn);

            // Links Section (right below "Remove Avatar" button on left side)
            const normalizeLinkUrl = window.FamilyStore.normalizeLinkUrl;
            const detectLinkLabel = window.FamilyStore.detectLinkLabel;
            let draftLinks = window.FamilyStore.normalizePersonLinks(raw.links);

            const linksSection = document.createElement('div');
            linksSection.className = 'edit-links-section';

            const linksHeader = document.createElement('div');
            linksHeader.className = 'field-label edit-links-header';
            linksHeader.textContent = 'Links';

            const linksList = document.createElement('div');
            linksList.className = 'edit-links-list';

            const renderLinksList = () => {
                linksList.innerHTML = '';
                if (!draftLinks.length) {
                    const empty = document.createElement('div');
                    empty.className = 'edit-links-empty';
                    empty.textContent = 'No links yet';
                    linksList.appendChild(empty);
                    return;
                }
                draftLinks.forEach((link, idx) => {
                    const pill = document.createElement('div');
                    pill.className = 'person-link-pill';

                    const anchor = document.createElement('a');
                    anchor.className = 'person-link-anchor';
                    anchor.href = link.url;
                    anchor.target = '_blank';
                    anchor.rel = 'noopener noreferrer';
                    anchor.title = link.url;
                    anchor.textContent = link.label;

                    const rmBtn = document.createElement('button');
                    rmBtn.type = 'button';
                    rmBtn.className = 'person-link-remove';
                    rmBtn.setAttribute('aria-label', `Remove ${link.label} link`);
                    rmBtn.title = 'Remove link';
                    rmBtn.innerHTML = '<svg width="9" height="9" viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M2 2l6 6M8 2L2 8"/></svg>';
                    rmBtn.addEventListener('click', (e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        draftLinks.splice(idx, 1);
                        renderLinksList();
                    });

                    pill.appendChild(anchor);
                    pill.appendChild(rmBtn);
                    linksList.appendChild(pill);
                });
            };

            const linksForm = document.createElement('div');
            linksForm.className = 'edit-links-form';

            const linkUrlInp = document.createElement('input');
            linkUrlInp.type = 'text';
            linkUrlInp.className = 'edit-link-url';
            linkUrlInp.placeholder = 'URL (e.g. fb.me/user)';
            linkUrlInp.autocomplete = 'off';
            linkUrlInp.spellcheck = false;

            const linkLabelInp = document.createElement('input');
            linkLabelInp.type = 'text';
            linkLabelInp.className = 'edit-link-label';
            linkLabelInp.placeholder = 'Label (auto)';
            linkLabelInp.autocomplete = 'off';

            const syncAutoLabelPlaceholder = () => {
                const rawVal = linkUrlInp.value.trim();
                if (!rawVal) {
                    linkLabelInp.placeholder = 'Label (auto)';
                    return;
                }
                const normalized = normalizeLinkUrl(rawVal);
                if (normalized) {
                    linkLabelInp.placeholder = detectLinkLabel(normalized);
                } else {
                    linkLabelInp.placeholder = 'Label (auto)';
                }
            };
            linkUrlInp.addEventListener('input', syncAutoLabelPlaceholder);

            const addLinkBtn = document.createElement('button');
            addLinkBtn.type = 'button';
            addLinkBtn.className = 'btn edit-link-add-btn';
            addLinkBtn.setAttribute('aria-label', 'Add link');
            addLinkBtn.title = 'Add link';
            addLinkBtn.innerHTML = '<svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M6 1.5v9M1.5 6h9"/></svg>';

            const tryAddDraftLink = (silentIfEmpty = false) => {
                const rawVal = linkUrlInp.value.trim();
                if (!rawVal) return silentIfEmpty ? true : false;
                const normalized = normalizeLinkUrl(rawVal);
                if (!normalized) {
                    toast('Enter a valid URL (e.g. facebook.com/user or fb.me/user).', 'error');
                    linkUrlInp.focus();
                    return false;
                }
                if (draftLinks.some(l => l.url === normalized)) {
                    toast('That link is already added.', 'info');
                    return false;
                }
                const label = linkLabelInp.value.trim() || detectLinkLabel(normalized);
                draftLinks.push({ url: normalized, label });
                linkUrlInp.value = '';
                linkLabelInp.value = '';
                linkLabelInp.placeholder = 'Label (auto)';
                renderLinksList();
                return true;
            };

            addLinkBtn.addEventListener('click', () => {
                if (tryAddDraftLink(false)) {
                    linkUrlInp.focus();
                } else if (!linkUrlInp.value.trim()) {
                    linkUrlInp.focus();
                }
            });

            const onLinkInputKey = (e) => {
                if (e.key === 'Enter') {
                    e.preventDefault();
                    e.stopPropagation();
                    tryAddDraftLink(false);
                }
            };
            linkUrlInp.addEventListener('keydown', onLinkInputKey);
            linkLabelInp.addEventListener('keydown', onLinkInputKey);

            const linkRow = document.createElement('div');
            linkRow.className = 'edit-links-row';
            linkRow.appendChild(linkLabelInp);
            linkRow.appendChild(addLinkBtn);

            linksForm.appendChild(linkUrlInp);
            linksForm.appendChild(linkRow);

            linksSection.appendChild(linksHeader);
            linksSection.appendChild(linksList);
            linksSection.appendChild(linksForm);
            avCol.appendChild(linksSection);
            renderLinksList();

            // Fields Column
            const fieldsCol = document.createElement('div');
            fieldsCol.className = 'edit-fields-col';

            const mkField = (labelText, value, placeholder, extraClass = '') => {
                const g = document.createElement('div');
                g.className = 'field-group';
                const l = document.createElement('label');
                l.className = 'field-label';
                l.textContent = labelText;
                const inp = document.createElement('input');
                inp.type = 'text';
                inp.className = `field-input ${extraClass}`.trim();
                inp.value = value || '';
                inp.placeholder = placeholder || '';
                g.appendChild(l);
                g.appendChild(inp);
                return { g, inp };
            };

            const nameField = mkField('Name', raw.name, 'Real or official full name');
            const nickField = mkField('Nickname', raw.nickname, 'Shown in gray everywhere', 'is-nick');

            // Medicine-pill angled gender toggle (M / F)
            const genderGroup = document.createElement('div');
            genderGroup.className = 'field-group';
            const gLabel = document.createElement('span');
            gLabel.className = 'field-label';
            gLabel.textContent = 'Gender';
            const gWrap = document.createElement('div');
            gWrap.className = 'gender-pill-wrap';
            const gPill = document.createElement('div');
            gPill.className = 'gender-pill' + (genderLocked ? ' is-locked' : '');

            const mBtn = document.createElement('button');
            mBtn.type = 'button';
            mBtn.className = 'gender-half male';
            mBtn.textContent = 'M';
            mBtn.disabled = genderLocked;

            const fBtn = document.createElement('button');
            fBtn.type = 'button';
            fBtn.className = 'gender-half female';
            fBtn.textContent = 'F';
            fBtn.disabled = genderLocked;

            const syncGenderButtons = () => {
                mBtn.classList.toggle('is-selected', selectedGender === 'M');
                fBtn.classList.toggle('is-selected', selectedGender === 'F');
                refreshEditAvatar(store.getImageUrl(personId));
            };
            mBtn.addEventListener('click', () => {
                if (genderLocked) return;
                selectedGender = selectedGender === 'M' ? null : 'M';
                syncGenderButtons();
            });
            fBtn.addEventListener('click', () => {
                if (genderLocked) return;
                selectedGender = selectedGender === 'F' ? null : 'F';
                syncGenderButtons();
            });
            gPill.appendChild(mBtn);
            gPill.appendChild(fBtn);
            gWrap.appendChild(gPill);
            if (genderLocked) {
                const lock = document.createElement('span');
                lock.className = 'gender-lock-note';
                lock.textContent = 'Locked (married / parent)';
                gWrap.appendChild(lock);
            }
            genderGroup.appendChild(gLabel);
            genderGroup.appendChild(gWrap);

            // Birth year — Expiry year ('X' means deceased without known year!)
            const yearsGroup = document.createElement('div');
            yearsGroup.className = 'field-group';
            const yLabel = document.createElement('label');
            yLabel.className = 'field-label';
            yLabel.textContent = 'Birth year — Expiry year (X = unknown)';
            const yRow = document.createElement('div');
            yRow.className = 'years-row';
            const birthInp = document.createElement('input');
            birthInp.type = 'text';
            birthInp.className = 'field-input';
            birthInp.placeholder = 'Birth';
            birthInp.value = raw.birthYear || '';
            const dash = document.createElement('span');
            dash.textContent = '—';
            const expInp = document.createElement('input');
            expInp.type = 'text';
            expInp.className = 'field-input';
            expInp.placeholder = 'Year or X';
            expInp.value = raw.deathYear || (raw.deceased ? 'X' : '');
            yRow.appendChild(birthInp);
            yRow.appendChild(dash);
            yRow.appendChild(expInp);
            yearsGroup.appendChild(yLabel);
            yearsGroup.appendChild(yRow);

            const noteField = mkField('Note', raw.note, 'Optional short note');

            fieldsCol.appendChild(nameField.g);
            fieldsCol.appendChild(nickField.g);
            fieldsCol.appendChild(genderGroup);
            fieldsCol.appendChild(yearsGroup);

            // Branch Name (ONLY if this person is the most ancient person / branch head!)
            let branchInp = null;
            if (branchObj) {
                const brField = mkField('Branch Name', branchObj.label, 'New Branch');
                branchInp = brField.inp;
                fieldsCol.appendChild(brField.g);

                // Suggest last part of real name as default when branch name is still "New Branch" / blank
                nameField.inp.addEventListener('blur', () => {
                    const cur = branchInp.value.trim();
                    if (!cur || cur === 'New Branch') {
                        const suggested = store.suggestBranchLabel(nameField.inp.value);
                        if (suggested !== 'New Branch') branchInp.value = suggested;
                    }
                });
            }

            // Marriage year editor(s)
            const marriageInputs = {};
            if (myMarriages.length) {
                const mGroup = document.createElement('div');
                mGroup.className = 'field-group';
                const ml = document.createElement('span');
                ml.className = 'field-label';
                ml.textContent = 'Marriage Year(s)';
                const mList = document.createElement('div');
                mList.className = 'marriage-years-list';
                myMarriages.forEach(m => {
                    const spId = m.husbandId === personId ? m.wifeId : m.husbandId;
                    const sp = db.people[spId];
                    const row = document.createElement('div');
                    row.className = 'marriage-year-row';
                    const spLbl = document.createElement('span');
                    spLbl.textContent = `With ${window.FamilyGraph.primaryName(sp) || '(Anonymous)'}`;
                    const yrInp = document.createElement('input');
                    yrInp.type = 'text';
                    yrInp.className = 'field-input';
                    yrInp.placeholder = 'Year';
                    yrInp.value = m.year || '';
                    marriageInputs[m.id] = yrInp;
                    row.appendChild(spLbl);
                    row.appendChild(yrInp);
                    mList.appendChild(row);
                });
                mGroup.appendChild(ml);
                mGroup.appendChild(mList);
                fieldsCol.appendChild(mGroup);
            }

            fieldsCol.appendChild(noteField.g);
            layout.appendChild(avCol);
            layout.appendChild(fieldsCol);

            const actions = document.createElement('div');
            actions.className = 'modal-actions';
            const cancelBtn = document.createElement('button');
            cancelBtn.type = 'button';
            cancelBtn.className = 'btn';
            cancelBtn.textContent = 'Cancel';
            cancelBtn.addEventListener('click', closeModal);

            const saveBtn = document.createElement('button');
            saveBtn.type = 'button';
            saveBtn.className = 'btn btn-accent';
            saveBtn.textContent = 'Save';

            const commitSave = () => {
                if (linkUrlInp.value.trim() && !tryAddDraftLink(true)) {
                    return;
                }
                const marriageYears = {};
                Object.entries(marriageInputs).forEach(([mid, inp]) => {
                    marriageYears[mid] = inp.value;
                });
                const payload = {
                    name: nameField.inp.value,
                    nickname: nickField.inp.value,
                    birthYear: birthInp.value,
                    expiryInput: expInp.value,
                    note: noteField.inp.value,
                    marriageYears,
                    links: draftLinks
                };
                if (!genderLocked) payload.gender = selectedGender;
                if (branchInp) payload.branchLabel = branchInp.value;

                const res = store.updatePerson(personId, payload);
                if (!res.ok) {
                    toast(res.error || 'Could not save changes.', 'error');
                    return;
                }
                const hasName = Boolean(String(payload.name || '').trim());
                closeModal();
                if (hasName) {
                    selectPerson(personId);
                }
            };

            saveBtn.addEventListener('click', commitSave);
            actions.appendChild(cancelBtn);
            actions.appendChild(saveBtn);

            card.appendChild(title);
            card.appendChild(layout);
            card.appendChild(actions);
            modalRoot.appendChild(card);
            modalRoot.classList.remove('hidden');
            syncGenderButtons();

            const onPaste = async (e) => {
                const items = e.clipboardData?.items || [];
                for (const it of items) {
                    if (it.type && it.type.startsWith('image/')) {
                        const file = it.getAsFile();
                        if (file) {
                            e.preventDefault();
                            await handleFile(file);
                            return;
                        }
                    }
                }
            };
            const onKey = (e) => {
                if (e.key === 'Escape') { e.preventDefault(); closeModal(); }
                else if (e.key === 'Enter' && e.target.tagName === 'INPUT') {
                    e.preventDefault();
                    commitSave();
                }
            };
            window.addEventListener('paste', onPaste);
            window.addEventListener('keydown', onKey);
            modalKeyCleanup = () => {
                window.removeEventListener('paste', onPaste);
                window.removeEventListener('keydown', onKey);
            };
            nameField.inp.focus();
        }

        // --------------------------------------------------------------------
        // Pan / Zoom / Global Wire-Up
        // --------------------------------------------------------------------
        function wireEvents() {
            // New Person FAB drag
            newPersonBtn.addEventListener('pointerdown', (e) => {
                if (e.button !== 0 && e.pointerType === 'mouse') return;
                e.preventDefault();
                e.stopPropagation();
                const startX = e.clientX;
                const startY = e.clientY;
                let started = false;

                const onMove = (mv) => {
                    if (!started && Math.hypot(mv.clientX - startX, mv.clientY - startY) >= 4) {
                        started = true;
                        startNewPersonDrag(mv.clientX, mv.clientY);
                    } else if (started && dragState) {
                        updateDrag(mv.clientX, mv.clientY);
                    }
                };
                const onUp = (up) => {
                    window.removeEventListener('pointermove', onMove);
                    window.removeEventListener('pointerup', onUp);
                    window.removeEventListener('pointercancel', onUp);
                    if (started) finishDrag(up.clientX, up.clientY);
                    else toast('Drag the New Person button onto a column or the Pill-Bar.', 'info');
                };
                window.addEventListener('pointermove', onMove);
                window.addEventListener('pointerup', onUp);
                window.addEventListener('pointercancel', onUp);
            });

            // Close modal when clicking backdrop
            modalRoot.addEventListener('click', (e) => {
                if (e.target === modalRoot) closeModal();
            });

            // Scroll to pan; Control+Scroll (or trackpad pinch) to zoom
            viewport.addEventListener('wheel', (e) => {
                e.preventDefault();
                hidePreview();
                if (e.ctrlKey) {
                    const rect = viewport.getBoundingClientRect();
                    const px = e.clientX - rect.left;
                    const py = e.clientY - rect.top;
                    const factor = Math.exp(-e.deltaY * 0.01);
                    zoomBy(factor, px, py, false);
                } else {
                    setTransform(tx - e.deltaX, ty - e.deltaY, scale, false);
                }
            }, { passive: false });

            // Canvas pan & pinch
            viewport.addEventListener('pointerdown', (e) => {
                if (e.button !== 0 && e.pointerType === 'mouse') return;
                if (e.target.closest('.tree-block') || e.target.closest('.edge-hit')) return;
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
                    isPanning = true;
                    hasPanned = true;
                    hidePreview();
                    return;
                }

                isPanning = true;
                hasPanned = false;
                panStartX = e.clientX;
                panStartY = e.clientY;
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

                if (!isPanning) return;
                const dx = e.clientX - panStartX;
                const dy = e.clientY - panStartY;
                if (!hasPanned && Math.hypot(dx, dy) > 5) {
                    hasPanned = true;
                    hidePreview();
                }
                if (hasPanned) {
                    setTransform(startTx + dx, startTy + dy, scale, false);
                }
            });

            const endPan = (e) => {
                if (!activePointers.has(e.pointerId)) return;
                activePointers.delete(e.pointerId);
                if (activePointers.size === 0) {
                    isPanning = false;
                    viewport.classList.remove('is-panning');
                    setTimeout(() => { hasPanned = false; }, 0);
                }
            };
            window.addEventListener('pointerup', endPan);
            window.addEventListener('pointercancel', endPan);

            viewport.addEventListener('click', (e) => {
                if (hasPanned) return;
                if (e.target === viewport || e.target === world || e.target === lanesEl || e.target === nodesEl) {
                    clearSelection(true);
                }
            });

            viewport.addEventListener('dblclick', (e) => {
                if (e.target === viewport || e.target === world || e.target === lanesEl || e.target === nodesEl) {
                    fitAll(true);
                }
            });

            // Clipboard image paste when a person is selected (and modal is closed)
            window.addEventListener('paste', async (e) => {
                if (openModalPersonId) return; // Handled by modal paste listener
                if (!activeSelection || activeSelection.mode !== 'person') return;
                const tag = (document.activeElement && document.activeElement.tagName) || '';
                if (tag === 'INPUT' || tag === 'TEXTAREA') return;
                const items = e.clipboardData?.items || [];
                for (const it of items) {
                    if (it.type && it.type.startsWith('image/')) {
                        const file = it.getAsFile();
                        if (file) {
                            e.preventDefault();
                            await applyClipboardOrFileImage(activeSelection.personId, file);
                            return;
                        }
                    }
                }
            });

            window.addEventListener('keydown', (e) => {
                if (!modalRoot.classList.contains('hidden')) return;
                if (inlineEditorCleanup) return;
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

        // --------------------------------------------------------------------
        // Balanced Branch Reorder Optimizer & Vector PDF Printing
        // --------------------------------------------------------------------
        function formatPxCompact(px) {
            return px >= 1000 ? `${(px / 1000).toFixed(1)}k px` : `${Math.round(px)} px`;
        }

        function optimizeBranches() {
            const result = window.FamilyGraph.computeBalancedBranchOrder(graph);
            if (!result) {
                toast('No cross-branch dashed lines to optimize.', 'info');
                return;
            }
            if (!result.changed) {
                toast(
                    `Branches are already well balanced (total ${formatPxCompact(result.before.total)}, longest ${formatPxCompact(result.before.max)}).`,
                    'info',
                    3200
                );
                return;
            }
            const res = store.setBranchOrder(result.orderedRootIds);
            if (!res.ok) {
                toast(res.error || 'Could not reorder branches.', 'error');
                return;
            }
            fitAll(true);
            toast(
                `Branches arranged: total ${formatPxCompact(result.before.total)} → ${formatPxCompact(result.after.total)}, longest ${formatPxCompact(result.before.max)} → ${formatPxCompact(result.after.max)}.`,
                'ok',
                4200
            );
        }

        function renderPrintSheet(targetGraph, highlightSpec) {
            if (!printSheetEl) return [];
            printSheetEl.innerHTML = '';

            const stage = document.createElement('div');
            stage.className = 'print-stage';

            // Conservative landscape printable area (A4 & US Letter minus 8mm margins & footer)
            const targetW = 960;
            const targetH = 630;
            const printScale = Math.min(1, targetW / targetGraph.worldWidth, targetH / targetGraph.worldHeight);
            const scaledW = Math.ceil(targetGraph.worldWidth * printScale);
            const scaledH = Math.ceil(targetGraph.worldHeight * printScale);

            const fitBox = document.createElement('div');
            fitBox.className = 'print-world-fit';
            fitBox.style.width = `${scaledW}px`;
            fitBox.style.height = `${scaledH}px`;

            const pWorld = document.createElement('div');
            pWorld.className = 'tree-world print-world';
            pWorld.style.width = `${targetGraph.worldWidth}px`;
            pWorld.style.height = `${targetGraph.worldHeight}px`;
            pWorld.style.transform = `scale(${printScale.toFixed(5)})`;

            // 1. Lanes, headers, branch tags
            const pLanes = document.createElement('div');
            pLanes.className = 'gen-lanes';
            targetGraph.lanes.forEach(lane => {
                const laneEl = document.createElement('div');
                laneEl.className = 'gen-lane';
                laneEl.style.left = `${lane.x}px`;
                laneEl.style.width = `${lane.width}px`;
                pLanes.appendChild(laneEl);

                const hdr = document.createElement('div');
                hdr.className = 'gen-header';
                hdr.textContent = lane.label;
                hdr.style.left = `${lane.x}px`;
                hdr.style.width = `${lane.width}px`;
                pLanes.appendChild(hdr);
            });
            targetGraph.branchMarkers.forEach(marker => {
                const tag = document.createElement('div');
                tag.className = 'branch-tag';
                tag.textContent = marker.label;
                tag.style.left = `${marker.x}px`;
                tag.style.top = `${marker.y}px`;
                pLanes.appendChild(tag);
            });

            // 2. Edges SVG
            const pEdges = svgEl('svg', {
                class: 'tree-edges',
                width: String(targetGraph.worldWidth),
                height: String(targetGraph.worldHeight),
                viewBox: `0 0 ${targetGraph.worldWidth} ${targetGraph.worldHeight}`
            });
            const pEdgeGroups = new Map();
            targetGraph.edges.forEach(edge => {
                const d = buildEdgePathData(edge);
                const g = svgEl('g', { class: 'edge-group' });
                if (highlightSpec) {
                    if (highlightSpec.mode === 'person') {
                        if (highlightSpec.yellowEdges.has(edge.id)) g.classList.add('is-yellow');
                        else if (highlightSpec.redEdges.has(edge.id)) g.classList.add('is-red');
                    } else if (highlightSpec.mode === 'path') {
                        g.classList.add('is-path');
                    }
                }
                g.appendChild(svgEl('path', {
                    class: `edge-path ${edge.colorKey}${edge.dashed ? ' is-dashed' : ''}`,
                    d
                }));
                g.appendChild(svgEl('circle', {
                    class: `edge-port ${edge.colorKey}`,
                    cx: edge.sx.toFixed(1),
                    cy: edge.sy.toFixed(1),
                    r: '2.6'
                }));
                g.appendChild(svgEl('circle', {
                    class: `edge-port ${edge.colorKey}`,
                    cx: edge.ex.toFixed(1),
                    cy: edge.ey.toFixed(1),
                    r: '2.6'
                }));
                pEdgeGroups.set(edge.id, g);
                pEdges.appendChild(g);
            });
            if (highlightSpec && highlightSpec.mode === 'person') {
                highlightSpec.redEdges.forEach(eId => {
                    const g = pEdgeGroups.get(eId);
                    if (g) pEdges.appendChild(g);
                });
                highlightSpec.yellowEdges.forEach(eId => {
                    const g = pEdgeGroups.get(eId);
                    if (g) pEdges.appendChild(g);
                });
            }

            // 3. Nodes + badges + image load promises
            const childExitCounts = new Map();
            const wifeExitCounts = new Map();
            const husbandCountByWife = new Map();
            targetGraph.edges.forEach(edge => {
                if (edge.kind === 'child') {
                    childExitCounts.set(edge.fromV, (childExitCounts.get(edge.fromV) || 0) + 1);
                } else if (edge.kind === 'spouse') {
                    wifeExitCounts.set(edge.fromV, (wifeExitCounts.get(edge.fromV) || 0) + 1);
                    if (edge.wifeId) {
                        const prev = husbandCountByWife.get(edge.wifeId);
                        if (prev) {
                            prev.husbandIds.add(edge.husbandId);
                            prev.wifeVNodes.add(edge.toV);
                        } else {
                            husbandCountByWife.set(edge.wifeId, {
                                husbandIds: new Set([edge.husbandId]),
                                wifeVNodes: new Set([edge.toV])
                            });
                        }
                    }
                }
            });
            const wifeEntranceHusbandCount = new Map();
            husbandCountByWife.forEach(info => {
                if (info.husbandIds.size >= 2) {
                    info.wifeVNodes.forEach(vId => wifeEntranceHusbandCount.set(vId, info.husbandIds.size));
                }
            });

            const pNodes = document.createElement('div');
            pNodes.className = 'tree-nodes';
            const imgPromises = [];

            targetGraph.vnodes.forEach(node => {
                const p = node.person;
                const gCls = `gender-${window.FamilyGraph.genderClass(p.gender)}`;
                const el = document.createElement('div');
                el.style.left = `${node.x}px`;
                el.style.top = `${node.y}px`;
                el.style.width = `${node.w}px`;
                el.style.height = `${node.h}px`;

                if (node.kind === 'daughter-ph' || node.kind === 'wife-ph') {
                    el.className = `tree-block is-placeholder ${node.kind === 'daughter-ph' ? 'is-daughter-ph' : 'is-wife-ph'}`;
                    if (node.kind === 'daughter-ph') {
                        const lineSvg = svgEl('svg', {
                            class: 'ph-transition-line',
                            viewBox: `0 0 ${node.w} ${node.h}`,
                            preserveAspectRatio: 'none'
                        });
                        const midY = node.h / 2;
                        const midX = node.w / 2;
                        lineSvg.appendChild(svgEl('line', {
                            x1: '0', y1: String(midY), x2: String(midX), y2: String(midY),
                            stroke: 'var(--color-female)', 'stroke-width': '2.2'
                        }));
                        lineSvg.appendChild(svgEl('line', {
                            x1: String(midX), y1: String(midY), x2: String(node.w), y2: String(midY),
                            stroke: 'var(--color-female)', 'stroke-width': '2.2', 'stroke-dasharray': '5 4'
                        }));
                        el.appendChild(lineSvg);
                    }
                    const lbl = document.createElement('span');
                    lbl.className = 'ph-status-label';
                    lbl.textContent = node.placeholderText;
                    el.appendChild(lbl);
                } else if (p.isAnon) {
                    el.className = `tree-block is-anonymous ${gCls}` + (node.subCol === 'right' ? ' is-married-wife' : '') + (p.deceased ? ' is-deceased' : '');
                } else {
                    el.className = `tree-block ${gCls}` + (node.subCol === 'right' ? ' is-married-wife' : '') + (p.deceased ? ' is-deceased' : '');
                    const av = document.createElement('div');
                    av.className = 'avatar-box';
                    av.style.backgroundColor = window.FamilyGraph.genderBgColor(p.gender);
                    window.FamilyGraph.applyAvatar(av, p, p.image);
                    if (p.image) {
                        imgPromises.push(new Promise((resolve) => {
                            const probe = new Image();
                            probe.onload = () => {
                                av.style.backgroundImage = `url("${p.image}")`;
                                av.removeAttribute('data-initials');
                                resolve();
                            };
                            probe.onerror = () => resolve();
                            probe.src = p.image;
                        }));
                    }

                    const info = document.createElement('div');
                    info.className = 'person-info';
                    const hasRealName = !!String(p.name || '').trim();
                    const nameWrap = document.createElement('div');
                    nameWrap.className = 'person-name-wrap' + (p.deceased ? ' is-deceased' : '');
                    const nameEl = document.createElement('div');
                    nameEl.className = 'person-name' + (!hasRealName ? ' is-nick-only' : '');
                    nameEl.textContent = window.FamilyGraph.displayName(p, false);
                    nameWrap.appendChild(nameEl);
                    info.appendChild(nameWrap);

                    if (hasRealName && p.nickname) {
                        const nickEl = document.createElement('div');
                        nickEl.className = 'person-nick';
                        nickEl.textContent = p.nickname;
                        info.appendChild(nickEl);
                    }
                    const years = window.FamilyGraph.formatYears(p);
                    const metaText = years || p.note || '';
                    if (metaText) {
                        const metaEl = document.createElement('div');
                        metaEl.className = 'person-meta' + (p.deceased ? ' is-late' : '');
                        metaEl.textContent = metaText;
                        info.appendChild(metaEl);
                    }
                    el.appendChild(av);
                    el.appendChild(info);
                }

                if (highlightSpec) {
                    if (highlightSpec.mode === 'person') {
                        if (highlightSpec.focusVNodes.has(node.id)) el.classList.add('is-focus');
                        else if (highlightSpec.yellowNodes.has(node.id)) el.classList.add('is-yellow');
                        else if (highlightSpec.redNodes.has(node.id)) el.classList.add('is-red');
                    } else if (highlightSpec.mode === 'path') {
                        if (highlightSpec.focusIds.has(node.personId)) el.classList.add('is-focus');
                        else el.classList.add('is-path');
                    }
                }

                const childCount = childExitCounts.get(node.id) || 0;
                const wifeCount = wifeExitCounts.get(node.id) || 0;
                const husbandCount = wifeEntranceHusbandCount.get(node.id) || 0;
                if (childCount >= 1) {
                    const badge = document.createElement('span');
                    badge.className = 'exit-count-badge is-child';
                    badge.textContent = String(childCount);
                    el.appendChild(badge);
                } else if (wifeCount >= 2) {
                    const badge = document.createElement('span');
                    badge.className = 'exit-count-badge is-spouse';
                    badge.textContent = String(wifeCount);
                    el.appendChild(badge);
                }
                if (husbandCount >= 2) {
                    const hBadge = document.createElement('span');
                    hBadge.className = 'exit-count-badge is-entrance is-spouse';
                    hBadge.textContent = String(husbandCount);
                    el.appendChild(hBadge);
                }

                pNodes.appendChild(el);
            });

            pWorld.appendChild(pLanes);
            pWorld.appendChild(pEdges);
            pWorld.appendChild(pNodes);
            fitBox.appendChild(pWorld);
            stage.appendChild(fitBox);

            // 4. Bottom footer: line legends + total people / anonymous count
            const footer = document.createElement('div');
            footer.className = 'print-footer';

            const legend = document.createElement('div');
            legend.className = 'print-legend';
            legend.innerHTML = [
                '<span class="legend-item"><span class="legend-swatch male"></span>Son</span>',
                '<span class="legend-item"><span class="legend-swatch female"></span>Daughter</span>',
                '<span class="legend-item"><span class="legend-swatch unknown"></span>Unknown</span>',
                '<span class="legend-item"><span class="legend-swatch spouse"></span>Spouse</span>',
                '<span class="legend-item"><span class="legend-swatch dashed"></span>Moved / Remarried</span>'
            ].join('');

            const total = targetGraph.stats ? targetGraph.stats.people : targetGraph.allPeople.length;
            const anon = targetGraph.stats ? targetGraph.stats.anonymous : targetGraph.allPeople.filter(p => p.isAnon).length;
            const counts = document.createElement('div');
            counts.className = 'print-counts';
            counts.innerHTML = `<span>${total}</span><span class="count-sep">/</span><span class="count-anon">${anon}</span>`;

            footer.appendChild(legend);
            footer.appendChild(counts);

            printSheetEl.appendChild(stage);
            printSheetEl.appendChild(footer);
            return imgPromises;
        }

        function buildSandboxedRearrangedGraph(subDb) {
            const imageUrlFn = (pid) => store.getImageUrl(pid);
            const initialGraph = window.FamilyGraph.buildGraph(subDb, imageUrlFn);
            const opt = window.FamilyGraph.computeBalancedBranchOrder(initialGraph);
            if (!opt || !opt.changed) return initialGraph;
            const byRoot = new Map((subDb.branches || []).map(b => [b.rootId, b]));
            const reordered = [];
            const seen = new Set();
            opt.orderedRootIds.forEach(rid => {
                const b = byRoot.get(rid);
                if (b && !seen.has(rid)) {
                    reordered.push(b);
                    seen.add(rid);
                }
            });
            (subDb.branches || []).forEach(b => {
                if (!seen.has(b.rootId)) reordered.push(b);
            });
            return window.FamilyGraph.buildGraph({ ...subDb, branches: reordered }, imageUrlFn);
        }

        async function printPdf() {
            hidePreview();

            let targetGraph = graph;
            let highlightSpec = null;
            let filename = 'family-tree.pdf';

            if (activeSelection && activeSelection.mode === 'person') {
                const subDb = window.FamilyGraph.buildFilteredSubDb(
                    store.getDb(),
                    activeSelection.sel.highlightedVNodes,
                    activeSelection.sel.highlightedEdges
                );
                targetGraph = buildSandboxedRearrangedGraph(subDb);
                const subSel = targetGraph.getSelectionGraph(activeSelection.personId);
                if (subSel) {
                    const focusP = targetGraph.byPersonId.get(activeSelection.personId);
                    const directSpouseIds = new Set();
                    if (focusP) {
                        const directMids = focusP.gender === 'M'
                            ? (targetGraph.husbandMarriages.get(focusP.id) || [])
                            : (focusP.gender === 'F' ? (targetGraph.wifeMarriages.get(focusP.id) || []) : []);
                        directMids.forEach(mid => {
                            const m = targetGraph.marriages.get(mid);
                            if (m) directSpouseIds.add(focusP.gender === 'M' ? m.wifeId : m.husbandId);
                        });
                    }
                    let hasSpouseLineage = false;
                    subSel.redNodes.forEach(vId => {
                        const vn = targetGraph.vnodes.get(vId);
                        if (vn && !directSpouseIds.has(vn.personId)) {
                            hasSpouseLineage = true;
                        }
                    });
                    const focusPerson = graph.byPersonId.get(activeSelection.personId);
                    const personSummaryText = window.FamilyGraph.formatPersonSummary(focusPerson, activeSelection.sel, graph);
                    highlightSpec = hasSpouseLineage
                        ? { mode: 'person', ...subSel, personSummaryText }
                        : {
                            mode: 'person',
                            focusVNodes: subSel.focusVNodes,
                            yellowNodes: new Set(),
                            yellowEdges: new Set(),
                            redNodes: subSel.redNodes,
                            redEdges: new Set(),
                            personSummaryText
                        };
                }
                const branch = (store.getDb().branches || []).find(b => b.rootId === activeSelection.personId);
                const focusPerson = graph.byPersonId.get(activeSelection.personId);
                const personLabel = window.FamilyGraph.displayName(focusPerson, false);
                const rawName = (branch && String(branch.label || '').trim())
                    ? String(branch.label).trim()
                    : (personLabel || String(activeSelection.personId || 'person'));
                const slug = rawName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'person';
                filename = `family-tree-${slug}.pdf`;
            } else if (activeSelection && activeSelection.mode === 'path') {
                const rawDb = store.getDb();
                const res = activeSelection.result;
                const bridgeVNodes = new Set(res.vnodeIds);
                const bridgeEdges = new Set(res.edgeIds);

                // Ensure any marriage referenced by a path child edge includes both spouses
                // so the parent-child connection stays intact in the compacted sub-graph.
                res.edgeIds.forEach(eId => {
                    let mid = null;
                    if (eId.startsWith('sp:')) mid = eId.slice(3);
                    else if (eId.startsWith('ch:')) mid = eId.slice(3).split(':')[0];
                    const m = mid ? rawDb.marriages[mid] : null;
                    if (!m) return;
                    bridgeVNodes.add(`person:${m.husbandId}`);
                    bridgeVNodes.add(`person:${m.wifeId}`);
                    bridgeEdges.add(`sp:${mid}`);
                });

                const subDb = window.FamilyGraph.buildFilteredSubDb(rawDb, bridgeVNodes, bridgeEdges);
                targetGraph = buildSandboxedRearrangedGraph(subDb);

                const pathPersonIds = new Set((res.hops || []).map(h => h.id));
                const pathEdges = new Set();
                targetGraph.edges.forEach(edge => {
                    if (res.edgeIds.has(edge.id)) pathEdges.add(edge.id);
                });

                const fromP = graph.byPersonId.get(activeSelection.fromId);
                const toP = graph.byPersonId.get(activeSelection.toId);
                const fromName = window.FamilyGraph.displayName(fromP, false) || activeSelection.fromId;
                const toName = window.FamilyGraph.displayName(toP, false) || activeSelection.toId;
                const hopCount = Math.max(0, (res.hops ? res.hops.length : 1) - 1);
                const personSummaryText = `${fromName} → ${toName} · ${hopCount === 0 ? 'Same person' : `${hopCount} ${hopCount === 1 ? 'step' : 'steps'}`}`;

                highlightSpec = {
                    mode: 'path',
                    focusIds: new Set([activeSelection.fromId, activeSelection.toId]),
                    pathPersonIds,
                    pathEdges,
                    personSummaryText
                };

                const slugifyName = (s, fb) => String(s || fb).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || fb;
                filename = `family-tree-path-${slugifyName(fromName, activeSelection.fromId)}-to-${slugifyName(toName, activeSelection.toId)}.pdf`;
            }

            try {
                toast('Exporting PDF…', 'info', 2000);
                await window.FamilyPdfExport.exportGraphToPdf(targetGraph, highlightSpec, filename);
                toast(`Downloaded ${filename}`, 'ok', 3000);
            } catch (err) {
                console.error('PDF export failed:', err);
                toast(`PDF export failed: ${err.message || err}`, 'error', 6000);
            }
        }

        return {
            setGraph,
            fitAll,
            setZoom,
            getScale: () => scale,
            zoomIn: () => zoomBy(1.28, null, null, true),
            zoomOut: () => zoomBy(0.78, null, null, true),
            optimizeBranches,
            printPdf,
            selectPerson,
            highlightPath,
            clearSelection,
            openEditDialog,
            getActiveSelection: () => activeSelection
        };
    }

    return { create };
})();
