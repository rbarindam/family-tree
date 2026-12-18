/* ============================================================================
 * FamilyTree Graph, Layout & Pathfinding Engine
 * Pure vanilla JS — zero prototype mutations, zero external dependencies.
 * Works identically on file:// and any static host.
 * ============================================================================ */

window.FamilyGraph = (function() {
    'use strict';

    const RELATION_COLORS = {
        FATHER: '#94e5f3',
        MOTHER: '#f3e69a',
        HUSBAND: '#ff9f82',
        WIFE: '#ff8fc3',
        SON: '#85bbf8',
        DAUGHTER: '#de8af3'
    };

    const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];

    const CARD_SINGLE_W = 162;
    const CARD_COUPLE_W = 294;
    const CARD_H = 48;
    const COL_GAP = 50;
    const ROW_GAP = 7;
    const SHELF_GAP_X = 12;
    const SHELF_GAP_Y = 12;
    const SHELF_CHANNEL_PAD = 10;
    const BRANCH_GAP = 20;
    const PAD_LEFT = 36;
    const PAD_RIGHT = 56;
    const PAD_TOP = 58;
    const PAD_BOTTOM = 64;

    const BRANCH_LABELS = {
        gopalmajhi: 'Biswas Branch',
        binodbihari: 'Mondal Branch',
        balarammitra: 'Mitra Branch',
        samarendu: 'Roy Branch',
        satish: 'Bose Branch'
    };

    // Preferred root & merge-anchor ordering for near-zero edge crossings while keeping every family intact.
    const PREFERRED_ROOT_ORDER = ['gopalmajhi', 'binodbihari', 'balarammitra', 'samarendu', 'satish'];
    const PREFERRED_PRIMARY_PARENT = {
        amulya: 'kunjabihari',
        nikhil: 'harinanda',
        arindam: 'nikhil',
        bhupal: 'satish'
    };
    const CHILD_WEIGHTS = {
        chandramohan: { harinanda: 10 },
        harinanda: { nikhil: 10 },
        kunjabihari: { amulya: -10 },
        balarammitra: { kamala: 10, amulya: 10 },
        samarendu: { chitra: 10, bhupal: 10 },
        satish: { bhupal: -10 },
        nikhil: { arindam: 10 }
    };

    const imageStateCache = new Map();

    function escapeHtml(value) {
        return String(value ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function toInitials(name) {
        const cleaned = String(name || '?').replace(/^Lt\.\s+/i, '').trim();
        if (!cleaned) return '?';
        const parts = cleaned.split(/\s+/);
        if (parts.length > 2) parts.splice(1, parts.length - 2);
        return parts.map(p => (p[0] || '').toUpperCase()).join('');
    }

    function applyAvatar(el, person) {
        if (!el || !person) return;
        el.style.backgroundColor = person.color || '#555';
        const cached = imageStateCache.get(person.image);
        if (cached === 'ok') {
            el.style.backgroundImage = `url("${person.image}")`;
            el.removeAttribute('data-initials');
            return;
        }
        if (cached === 'err') {
            el.style.backgroundImage = '';
            el.setAttribute('data-initials', toInitials(person.name));
            return;
        }
        // Show initials immediately as placeholder while image loads so overview stays vibrant.
        el.setAttribute('data-initials', toInitials(person.name));
        const img = new Image();
        img.onload = () => {
            imageStateCache.set(person.image, 'ok');
            el.style.backgroundImage = `url("${person.image}")`;
            el.removeAttribute('data-initials');
        };
        img.onerror = () => {
            imageStateCache.set(person.image, 'err');
            el.style.backgroundImage = '';
            el.setAttribute('data-initials', toInitials(person.name));
        };
        img.src = person.image;
    }

    function displayName(person) {
        return person.late ? `Lt. ${person.name}` : person.name;
    }

    function buildGraph(peopleList) {
        const byUnitId = new Map();
        const byPersonId = new Map();
        const unitIdOf = new Map();
        const allPeople = [];

        peopleList.forEach(unit => {
            byUnitId.set(unit.id, unit);
            byPersonId.set(unit.id, unit);
            unitIdOf.set(unit.id, unit.id);
            allPeople.push(unit);
            if (unit.spouse) {
                byPersonId.set(unit.spouse.id, unit.spouse);
                unitIdOf.set(unit.spouse.id, unit.id);
                allPeople.push(unit.spouse);
            }
        });

        const getUnitId = (id) => (id && unitIdOf.has(id) ? unitIdOf.get(id) : null);

        // Build couple-unit DAG edges
        const parentUnits = new Map();
        const childUnits = new Map();
        const parentEdgeRefs = new Map(); // childUnit -> [{ fromUnit, childPersonId, calling }]
        const edges = [];

        peopleList.forEach(unit => {
            parentUnits.set(unit.id, []);
            childUnits.set(unit.id, []);
            parentEdgeRefs.set(unit.id, []);
        });

        const addParentLink = (childUnitId, parentRawId, childPerson) => {
            const pUnitId = getUnitId(parentRawId);
            if (!pUnitId || pUnitId === childUnitId) return;
            const list = parentUnits.get(childUnitId);
            if (!list.includes(pUnitId)) {
                list.push(pUnitId);
                childUnits.get(pUnitId).push(childUnitId);
            }
            parentEdgeRefs.get(childUnitId).push({
                fromUnit: pUnitId,
                toUnit: childUnitId,
                childPersonId: childPerson.id,
                calling: childPerson.calling || 'neutral'
            });
        };

        peopleList.forEach(unit => {
            if (unit.parent) addParentLink(unit.id, unit.parent, unit);
            if (unit.spouse && unit.spouse.parent) addParentLink(unit.id, unit.spouse.parent, unit.spouse);
        });

        // Also infer any one-way parent.kids references if missing back-pointers.
        peopleList.forEach(unit => {
            (unit.kids || []).forEach(kidId => {
                const kUnitId = getUnitId(kidId);
                if (!kUnitId || kUnitId === unit.id) return;
                if (!parentUnits.get(kUnitId).includes(unit.id)) {
                    const person = byPersonId.get(kidId) || byUnitId.get(kUnitId);
                    addParentLink(kUnitId, unit.id, person);
                }
            });
        });

        // Build individual-level adjacency for shortest-path Family Link finder.
        const adj = new Map();
        allPeople.forEach(p => adj.set(p.id, []));

        const pushAdj = (fromId, toId, relation) => {
            if (!fromId || !toId || fromId === toId || !adj.has(fromId) || !adj.has(toId)) return;
            const list = adj.get(fromId);
            if (!list.some(item => item.id === toId)) {
                list.push({ id: toId, relation });
            }
        };

        peopleList.forEach(unit => {
            // Spouse relation
            if (unit.spouse) {
                pushAdj(unit.id, unit.spouse.id, unit.spouse.gender === 'Male' ? 'HUSBAND' : 'WIFE');
                pushAdj(unit.spouse.id, unit.id, unit.gender === 'Male' ? 'HUSBAND' : 'WIFE');
            }
            // Parent <-> child links connect children directly to BOTH parents of the couple!
            const kidIds = new Set(unit.kids || []);
            childUnits.get(unit.id).forEach(cuId => {
                const refs = parentEdgeRefs.get(cuId).filter(r => r.fromUnit === unit.id);
                refs.forEach(r => kidIds.add(r.childPersonId));
            });

            kidIds.forEach(kidId => {
                const kid = byPersonId.get(kidId);
                if (!kid) return;
                const kidRel = kid.gender === 'Male' ? 'SON' : 'DAUGHTER';
                const p1Rel = unit.gender === 'Male' ? 'FATHER' : 'MOTHER';
                pushAdj(unit.id, kid.id, kidRel);
                pushAdj(kid.id, unit.id, p1Rel);
                if (unit.spouse) {
                    const p2Rel = unit.spouse.gender === 'Male' ? 'FATHER' : 'MOTHER';
                    pushAdj(unit.spouse.id, kid.id, kidRel);
                    pushAdj(kid.id, unit.spouse.id, p2Rel);
                }
            });
        });

        // Compute exact generation levels per connected component via BFS constraints.
        const genMap = new Map();
        const visitedGen = new Set();
        let maxGen = 0;

        peopleList.forEach(unit => {
            if (visitedGen.has(unit.id)) return;
            const comp = [];
            const rel = new Map([[unit.id, 0]]);
            const queue = [unit.id];
            visitedGen.add(unit.id);

            while (queue.length) {
                const u = queue.shift();
                comp.push(u);
                const ru = rel.get(u);
                for (const p of parentUnits.get(u)) {
                    if (!rel.has(p)) {
                        rel.set(p, ru - 1);
                        visitedGen.add(p);
                        queue.push(p);
                    }
                }
                for (const c of childUnits.get(u)) {
                    if (!rel.has(c)) {
                        rel.set(c, ru + 1);
                        visitedGen.add(c);
                        queue.push(c);
                    }
                }
            }

            const minRel = Math.min(...comp.map(id => rel.get(id)));
            comp.forEach(id => {
                const g = rel.get(id) - minRel;
                genMap.set(id, g);
                if (g > maxGen) maxGen = g;
            });
        });

        // Build primary spanning tree for clean layout placement.
        const treeKids = new Map();
        const primaryParentOf = new Map();
        peopleList.forEach(unit => treeKids.set(unit.id, []));

        peopleList.forEach(unit => {
            const ps = parentUnits.get(unit.id);
            if (!ps.length) return;
            const preferred = PREFERRED_PRIMARY_PARENT[unit.id];
            const chosen = preferred && ps.includes(preferred) ? preferred : ps[0];
            primaryParentOf.set(unit.id, chosen);
            treeKids.get(chosen).push(unit.id);
        });

        // Order siblings inside each parent (push cross-branch connectors toward adjacent families).
        treeKids.forEach((list, parentId) => {
            const weights = CHILD_WEIGHTS[parentId];
            if (!weights) return;
            list.sort((a, b) => (weights[a] || 0) - (weights[b] || 0));
        });

        // Order roots using preferred order (unknown future roots appended after).
        const roots = peopleList
            .filter(unit => parentUnits.get(unit.id).length === 0)
            .map(unit => unit.id);

        roots.sort((a, b) => {
            const ia = PREFERRED_ROOT_ORDER.indexOf(a);
            const ib = PREFERRED_ROOT_ORDER.indexOf(b);
            if (ia === -1 && ib === -1) return a.localeCompare(b);
            if (ia === -1) return 1;
            if (ib === -1) return -1;
            return ia - ib;
        });

        // Build edge objects with bridge flag.
        let edgeSeq = 0;
        peopleList.forEach(unit => {
            const refs = parentEdgeRefs.get(unit.id);
            // Deduplicate if same parent unit appears twice (rare safety guard)
            const seenFrom = new Set();
            refs.forEach((ref) => {
                if (seenFrom.has(ref.fromUnit)) return;
                seenFrom.add(ref.fromUnit);
                const isBridge = primaryParentOf.get(unit.id) !== ref.fromUnit;
                edges.push({
                    id: `e${edgeSeq++}`,
                    fromUnit: ref.fromUnit,
                    toUnit: ref.toUnit,
                    childPersonId: ref.childPersonId,
                    calling: ref.calling,
                    isBridge,
                    portIndex: 0,
                    portCount: 1,
                    shelfRoute: null
                });
            });
        });

        // Assign left-edge vertical port offsets for dual-parent couple cards.
        const incomingByUnit = new Map();
        edges.forEach(edge => {
            if (!incomingByUnit.has(edge.toUnit)) incomingByUnit.set(edge.toUnit, []);
            incomingByUnit.get(edge.toUnit).push(edge);
        });

        // Compute horizontal layout with leaf shelves!
        const colCount = maxGen + 1;
        const colMaxW = new Array(colCount).fill(CARD_SINGLE_W);
        peopleList.forEach(unit => {
            const g = genMap.get(unit.id);
            const w = unit.spouse ? CARD_COUPLE_W : CARD_SINGLE_W;
            if (w > colMaxW[g]) colMaxW[g] = w;
        });

        const colX = [];
        let cursorX = PAD_LEFT;
        for (let g = 0; g < colCount; g++) {
            colX[g] = cursorX;
            cursorX += colMaxW[g] + COL_GAP;
        }

        function shelfColsFor(parentId, leafCount) {
            if (leafCount <= 1) return 1;
            const g = genMap.get(parentId);
            if (g <= 2) return 1;
            if (g === 3) return Math.min(leafCount, 4);
            if (g === 4) return Math.min(leafCount, 3);
            return Math.min(leafCount, 2);
        }

        function measureSubtree(unitId) {
            const ks = treeKids.get(unitId);
            if (!ks.length) return CARD_H;

            const intKids = ks.filter(k => treeKids.get(k).length > 0);
            const leafKids = ks.filter(k => treeKids.get(k).length === 0);

            let total = 0;
            intKids.forEach((k, idx) => {
                total += measureSubtree(k) + (idx > 0 ? ROW_GAP : 0);
            });

            if (leafKids.length) {
                const cols = shelfColsFor(unitId, leafKids.length);
                const rows = Math.ceil(leafKids.length / cols);
                const isMultiCol = cols > 1;
                const rowPitch = CARD_H + (isMultiCol ? SHELF_GAP_Y : ROW_GAP);
                const shelfH = (isMultiCol ? SHELF_CHANNEL_PAD : 0) + rows * rowPitch - (isMultiCol ? SHELF_GAP_Y : ROW_GAP);
                total += (intKids.length > 0 ? ROW_GAP : 0) + shelfH;
            }

            return Math.max(CARD_H, total);
        }

        const positions = new Map(); // unitId -> { x, y, w, h, gen, isShelfLeaf }
        const shelfGroups = []; // metadata for clean channel routing
        const edgeByKey = new Map();
        edges.forEach(e => edgeByKey.set(`${e.fromUnit}->${e.toUnit}`, e));

        function placeSubtree(unitId, topY) {
            const unit = byUnitId.get(unitId);
            const g = genMap.get(unitId);
            const w = unit.spouse ? CARD_COUPLE_W : CARD_SINGLE_W;
            const ks = treeKids.get(unitId);

            if (!ks.length) {
                positions.set(unitId, { x: colX[g], y: topY, w, h: CARD_H, gen: g });
                return topY + CARD_H;
            }

            const intKids = ks.filter(k => treeKids.get(k).length > 0);
            const leafKids = ks.filter(k => treeKids.get(k).length === 0);
            const subH = measureSubtree(unitId);
            let curY = topY;

            // Place internal child subtrees and remember their vertical centers
            const anchorYs = [];
            intKids.forEach((k, idx) => {
                if (idx > 0) curY += ROW_GAP;
                const kh = measureSubtree(k);
                placeSubtree(k, curY);
                const kp = positions.get(k);
                anchorYs.push(kp.y + kp.h / 2);
                curY += kh;
            });

            // Place leaf kids in compact horizontal shelf using otherwise empty rightward columns
            if (leafKids.length) {
                if (intKids.length > 0) curY += ROW_GAP;
                const cols = shelfColsFor(unitId, leafKids.length);
                const isMultiCol = cols > 1;
                const startX = colX[g + 1];

                // Compute per-shelf-column width so couples on a shelf never collide
                const shelfColW = new Array(cols).fill(CARD_SINGLE_W);
                leafKids.forEach((k, idx) => {
                    const c = idx % cols;
                    const kw = byUnitId.get(k).spouse ? CARD_COUPLE_W : CARD_SINGLE_W;
                    if (kw > shelfColW[c]) shelfColW[c] = kw;
                });
                const shelfColX = [];
                let sx = startX;
                for (let c = 0; c < cols; c++) {
                    shelfColX[c] = sx;
                    sx += shelfColW[c] + SHELF_GAP_X;
                }

                const shelfStartY = curY + (isMultiCol ? SHELF_CHANNEL_PAD : 0);
                const rowPitch = CARD_H + (isMultiCol ? SHELF_GAP_Y : ROW_GAP);

                leafKids.forEach((k, idx) => {
                    const r = Math.floor(idx / cols);
                    const c = idx % cols;
                    const kw = byUnitId.get(k).spouse ? CARD_COUPLE_W : CARD_SINGLE_W;
                    const ky = shelfStartY + r * rowPitch;
                    positions.set(k, { x: shelfColX[c], y: ky, w: kw, h: CARD_H, gen: g + 1 });
                    anchorYs.push(ky + CARD_H / 2);

                    if (isMultiCol && c > 0) {
                        const edge = edgeByKey.get(`${unitId}->${k}`);
                        if (edge) {
                            edge.shelfRoute = {
                                channelY: ky - SHELF_GAP_Y * 0.55,
                                entryX: startX - COL_GAP * 0.38,
                                targetX: shelfColX[c] + Math.min(28, kw * 0.25),
                                targetY: ky
                            };
                        }
                    }
                });

                const rows = Math.ceil(leafKids.length / cols);
                curY = shelfStartY + rows * rowPitch - (isMultiCol ? SHELF_GAP_Y : ROW_GAP);
                shelfGroups.push({ parentId: unitId, leafKids, cols });
            }

            // Center parent vertically relative to its children (clamped inside its subtree band)
            const centerRef = anchorYs.length
                ? (Math.min(...anchorYs) + Math.max(...anchorYs)) / 2
                : topY + subH / 2;
            const myY = Math.max(topY, Math.min(topY + subH - CARD_H, centerRef - CARD_H / 2));
            positions.set(unitId, { x: colX[g], y: myY, w, h: CARD_H, gen: g });
            return topY + subH;
        }

        let worldCursorY = PAD_TOP;
        const branchMarkers = [];
        roots.forEach((rootId, idx) => {
            if (idx > 0) worldCursorY += BRANCH_GAP;
            const rh = measureSubtree(rootId);
            placeSubtree(rootId, worldCursorY);
            const rp = positions.get(rootId);
            branchMarkers.push({
                rootId,
                label: BRANCH_LABELS[rootId] || `${byUnitId.get(rootId).name.split(' ').slice(-1)[0]} Branch`,
                x: rp.x,
                y: rp.y
            });
            worldCursorY += rh;
        });

        // Sort incoming edges per dual-parent couple by parent Y so upper parent attaches to upper port!
        incomingByUnit.forEach((list) => {
            if (list.length <= 1) return;
            list.sort((a, b) => positions.get(a.fromUnit).y - positions.get(b.fromUnit).y);
            list.forEach((edge, i) => {
                edge.portIndex = i;
                edge.portCount = list.length;
            });
        });

        // Compute tight world bounds (including shelves extending past colMaxW[maxGen])
        let maxX = 0;
        let maxY = 0;
        positions.forEach(pos => {
            if (pos.x + pos.w > maxX) maxX = pos.x + pos.w;
            if (pos.y + pos.h > maxY) maxY = pos.y + pos.h;
        });

        const worldWidth = maxX + PAD_RIGHT;
        const worldHeight = maxY + PAD_BOTTOM;

        // Precompute generation lanes for subtle timeline header backdrop
        const lanes = [];
        for (let g = 0; g < colCount; g++) {
            lanes.push({
                gen: g,
                label: `Gen ${ROMAN[g] || g + 1}`,
                x: colX[g] - 12,
                width: colMaxW[g] + 24,
                centerX: colX[g] + colMaxW[g] / 2
            });
        }

        // Precompute search index (sorted cleanly, matches name & nickname)
        const searchEntries = allPeople.map(person => ({
            person,
            unitId: unitIdOf.get(person.id),
            nameLower: (person.name || '').toLowerCase(),
            nickLower: (person.nickname || '').toLowerCase()
        }));

        function searchPeople(query, limit = 12) {
            const raw = String(query || '').trim();
            if (raw.length < 1) return { results: [], total: 0 };
            const lower = raw.toLowerCase();
            const pattern = new RegExp(
                raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '.+'),
                'i'
            );

            const scored = [];
            for (const entry of searchEntries) {
                const nameMatch = pattern.test(entry.nameLower);
                const nickMatch = entry.nickLower && pattern.test(entry.nickLower);
                if (!nameMatch && !nickMatch) continue;

                let rank = 4;
                if (entry.nameLower === lower || entry.nickLower === lower) rank = 0;
                else if (entry.nameLower.startsWith(lower)) rank = 1;
                else if (entry.nickLower.startsWith(lower)) rank = 2;
                else if (entry.nameLower.split(/\s+/).some(part => part.startsWith(lower))) rank = 3;

                scored.push({ person: entry.person, unitId: entry.unitId, rank });
            }

            scored.sort((a, b) => a.rank - b.rank || a.person.name.localeCompare(b.person.name));
            return {
                results: scored.slice(0, limit).map(s => s.person),
                total: scored.length
            };
        }

        function getSelectionGraph(personId) {
            const focusUnitId = getUnitId(personId);
            if (!focusUnitId) return null;

            const ancestorUnits = new Set();
            const descendantUnits = new Set();
            const highlightedEdges = new Set();

            // Walk UP both spouses' parents
            const walkUp = (uId) => {
                for (const edge of edges) {
                    if (edge.toUnit !== uId) continue;
                    highlightedEdges.add(edge.id);
                    if (!ancestorUnits.has(edge.fromUnit)) {
                        ancestorUnits.add(edge.fromUnit);
                        walkUp(edge.fromUnit);
                    }
                }
            };

            // Walk DOWN all children
            const walkDown = (uId) => {
                for (const edge of edges) {
                    if (edge.fromUnit !== uId) continue;
                    highlightedEdges.add(edge.id);
                    if (!descendantUnits.has(edge.toUnit)) {
                        descendantUnits.add(edge.toUnit);
                        walkDown(edge.toUnit);
                    }
                }
            };

            walkUp(focusUnitId);
            walkDown(focusUnitId);

            const highlightedUnits = new Set([focusUnitId, ...ancestorUnits, ...descendantUnits]);
            return {
                focusPersonId: byPersonId.has(personId) ? personId : focusUnitId,
                focusUnitId,
                ancestorUnits,
                descendantUnits,
                highlightedUnits,
                highlightedEdges
            };
        }

        function findShortestPath(fromId, toId) {
            if (!byPersonId.has(fromId) || !byPersonId.has(toId)) return null;
            if (fromId === toId) {
                return {
                    hops: [{ id: fromId, person: byPersonId.get(fromId), relation: null, prevId: null }],
                    unitIds: new Set([getUnitId(fromId)]),
                    edgeIds: new Set()
                };
            }

            const prev = new Map([[fromId, null]]);
            const queue = [fromId];
            let found = false;

            while (queue.length && !found) {
                const current = queue.shift();
                const neighbors = adj.get(current) || [];
                for (const nb of neighbors) {
                    if (prev.has(nb.id)) continue;
                    prev.set(nb.id, { from: current, relation: nb.relation });
                    if (nb.id === toId) {
                        found = true;
                        break;
                    }
                    queue.push(nb.id);
                }
            }

            if (!found) return null;

            const hops = [];
            let cursor = toId;
            while (cursor !== null) {
                const step = prev.get(cursor);
                hops.push({
                    id: cursor,
                    person: byPersonId.get(cursor),
                    relation: step ? step.relation : null,
                    prevId: step ? step.from : null
                });
                cursor = step ? step.from : null;
            }
            hops.reverse();

            // Also collect matching tree units & edges so "Show on Tree" lights up the exact path!
            const unitIds = new Set();
            const edgeIds = new Set();
            hops.forEach(hop => unitIds.add(getUnitId(hop.id)));

            for (let i = 1; i < hops.length; i++) {
                const uA = getUnitId(hops[i - 1].id);
                const uB = getUnitId(hops[i].id);
                if (uA === uB) continue;
                const matchEdge = edges.find(
                    e => (e.fromUnit === uA && e.toUnit === uB) || (e.fromUnit === uB && e.toUnit === uA)
                );
                if (matchEdge) edgeIds.add(matchEdge.id);
            }

            return { hops, unitIds, edgeIds };
        }

        function getRandomPersonId() {
            return allPeople[Math.floor(Math.random() * allPeople.length)].id;
        }

        function getUnitBounds(unitSet) {
            let minX = Infinity, minY = Infinity, maxBX = -Infinity, maxBY = -Infinity;
            unitSet.forEach(uId => {
                const p = positions.get(uId);
                if (!p) return;
                if (p.x < minX) minX = p.x;
                if (p.y < minY) minY = p.y;
                if (p.x + p.w > maxBX) maxBX = p.x + p.w;
                if (p.y + p.h > maxBY) maxBY = p.y + p.h;
            });
            if (!isFinite(minX)) return null;
            return { x: minX, y: minY, width: maxBX - minX, height: maxBY - minY };
        }

        return {
            units: peopleList,
            allPeople,
            byUnitId,
            byPersonId,
            getUnitId,
            parentUnits,
            childUnits,
            edges,
            positions,
            lanes,
            branchMarkers,
            worldWidth,
            worldHeight,
            searchPeople,
            getSelectionGraph,
            findShortestPath,
            getRandomPersonId,
            getUnitBounds,
            stats: {
                units: peopleList.length,
                people: allPeople.length,
                generations: colCount
            }
        };
    }

    return {
        RELATION_COLORS,
        escapeHtml,
        toInitials,
        applyAvatar,
        displayName,
        buildGraph
    };
})();
