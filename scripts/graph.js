/* ============================================================================
 * FamilyTree v2 Graph, Serial-Monogamy Layout & Pathfinding Engine
 * Pure vanilla JS — individual blocks, 2-sub-column generation layout,
 * married-daughter footprints, remarried-wife placeholders, recursive
 * yellow/red highlighting, and BFS shortest pathfinder.
 * ============================================================================ */

window.FamilyGraph = (function() {
    'use strict';

    const RELATION_COLORS = {
        FATHER: '#94e5f3',
        MOTHER: '#f3e69a',
        HUSBAND: '#ff9f82',
        WIFE: '#ff8fc3',
        SON: '#85bbf8',
        DAUGHTER: '#de8af3',
        CHILD: '#cf9033'
    };

    const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII', 'XIV', 'XV'];

    // Geometry constants
    const BLOCK_W = 152;
    const BLOCK_H = 48;
    const SPOUSE_GAP = 26;
    const GEN_COL_W = BLOCK_W * 2 + SPOUSE_GAP; // 330px: left sub-col + spouse gap + right sub-col
    const COL_GAP = 66;
    const ROW_GAP = 9;
    const WIFE_GAP = 16;
    const BRANCH_GAP = 26;
    const PAD_LEFT = 48;
    const PAD_RIGHT = 64;
    const PAD_TOP = 64;
    const PAD_BOTTOM = 76;

    const imageStateCache = new Map();

    function clearImageCache(personId) {
        if (!personId) {
            imageStateCache.clear();
            return;
        }
        for (const key of imageStateCache.keys()) {
            if (key.includes(`/${personId}.jpg`)) {
                imageStateCache.delete(key);
            }
        }
    }

    function colorForId(id) {
        let hash = 0;
        const s = String(id || 'x');
        for (let i = 0; i < s.length; i++) {
            hash = ((hash << 5) - hash) + s.charCodeAt(i);
            hash |= 0;
        }
        const hue = Math.abs(hash) % 360;
        const sat = 30 + (Math.abs(hash >> 8) % 18);
        const light = 28 + (Math.abs(hash >> 16) % 14);
        return `hsl(${hue}, ${sat}%, ${light}%)`;
    }

    function genderBgColor(gender) {
        if (gender === 'M') return '#234469';
        if (gender === 'F') return '#542561';
        return '#593d16';
    }

    function genderClass(gender) {
        if (gender === 'M') return 'male';
        if (gender === 'F') return 'female';
        return 'unknown';
    }

    function escapeHtml(value) {
        return String(value ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function isAnonymous(person) {
        if (!person) return true;
        return !String(person.name || '').trim() && !String(person.nickname || '').trim();
    }

    function primaryName(person) {
        if (!person) return '';
        const real = String(person.name || '').trim();
        if (real) return real;
        return String(person.nickname || '').trim();
    }

    function displayName(person, includeHaloPrefix = true) {
        if (!person) return '';
        const base = primaryName(person);
        if (!base) return '';
        return includeHaloPrefix && person.deceased ? `৺ ${base}` : base;
    }

    function formatYears(person) {
        if (!person) return '';
        const b = String(person.birthYear || '').trim();
        const d = String(person.deathYear || '').trim(); // NEVER emit 'X'
        if (b && d) return `${b}–${d}`;
        if (b) return `b. ${b}`;
        if (d) return `d. ${d}`;
        return '';
    }

    function toInitials(person) {
        const cleaned = primaryName(person).replace(/^(?:Lt\.\s+|৺\s*)/i, '').trim();
        if (!cleaned) return '?';
        const parts = cleaned.split(/\s+/);
        if (parts.length > 2) parts.splice(1, parts.length - 2);
        return parts.map(p => (p[0] || '').toUpperCase()).join('');
    }

    function applyAvatar(el, person, imageUrlOverride) {
        if (!el || !person) return;
        const imgUrl = imageUrlOverride !== undefined ? imageUrlOverride : (person.image || '');
        el.style.backgroundColor = genderBgColor(person.gender);
        el.classList.toggle('is-deceased', !!person.deceased);

        if (!imgUrl) {
            el.style.backgroundImage = '';
            el.setAttribute('data-initials', toInitials(person));
            return;
        }
        const cached = imageStateCache.get(imgUrl);
        if (cached === 'ok') {
            el.style.backgroundImage = `url("${imgUrl}")`;
            el.removeAttribute('data-initials');
            return;
        }
        if (cached === 'err') {
            el.style.backgroundImage = '';
            el.setAttribute('data-initials', toInitials(person));
            return;
        }
        el.setAttribute('data-initials', toInitials(person));
        const img = new Image();
        img.onload = () => {
            imageStateCache.set(imgUrl, 'ok');
            el.style.backgroundImage = `url("${imgUrl}")`;
            el.removeAttribute('data-initials');
        };
        img.onerror = () => {
            imageStateCache.set(imgUrl, 'err');
            el.style.backgroundImage = '';
            el.setAttribute('data-initials', toInitials(person));
        };
        img.src = imgUrl;
    }

    function getOrderedIds(listed, fallbackIds) {
        const out = [];
        const seen = new Set();
        for (const id of listed || []) {
            if (fallbackIds.has(id) && !seen.has(id)) {
                out.push(id);
                seen.add(id);
            }
        }
        for (const id of fallbackIds) {
            if (!seen.has(id)) out.push(id);
        }
        return out;
    }

    function buildGraph(db, getImageUrlFn) {
        const peopleMap = db.people || {};
        const marriagesMap = db.marriages || {};
        const branchesList = Array.isArray(db.branches) ? db.branches : [];
        const daughterStatusMap = db.daughterStatus || {};
        const hOrderMap = db.husbandWifeOrder || {};
        const wOrderMap = db.wifeMarriageOrder || {};

        const resolveImage = (pid) => {
            if (typeof getImageUrlFn === 'function') return getImageUrlFn(pid);
            if (db.useImages === false) return '';
            const dir = db.imageDir === undefined ? 'db/images' : (db.imageDir || '');
            return dir ? `${dir}/${pid}.jpg` : '';
        };

        // Enriched people lookup
        const byPersonId = new Map();
        const allPeople = [];
        for (const raw of Object.values(peopleMap)) {
            const p = {
                ...raw,
                image: resolveImage(raw.id),
                color: colorForId(raw.id),
                isAnon: isAnonymous(raw)
            };
            byPersonId.set(p.id, p);
            allPeople.push(p);
        }

        // Index marriages per husband and wife in strict order
        const rawHSet = new Map();
        const rawWSet = new Map();
        const parentMarriageOf = new Map(); // childId -> marriageId
        const marriageById = new Map();

        for (const m of Object.values(marriagesMap)) {
            if (!byPersonId.has(m.husbandId) || !byPersonId.has(m.wifeId)) continue;
            marriageById.set(m.id, m);
            if (!rawHSet.has(m.husbandId)) rawHSet.set(m.husbandId, new Set());
            rawHSet.get(m.husbandId).add(m.id);
            if (!rawWSet.has(m.wifeId)) rawWSet.set(m.wifeId, new Set());
            rawWSet.get(m.wifeId).add(m.id);
            for (const cid of m.children || []) {
                if (byPersonId.has(cid) && !parentMarriageOf.has(cid)) {
                    parentMarriageOf.set(cid, m.id);
                }
            }
        }

        const husbandMarriages = new Map(); // hid -> [mid...]
        const wifeMarriages = new Map();    // wid -> [mid...]
        const lastMarriageOfWife = new Map(); // wid -> mid

        for (const [hid, set] of rawHSet.entries()) {
            husbandMarriages.set(hid, getOrderedIds(hOrderMap[hid], set));
        }
        for (const [wid, set] of rawWSet.entries()) {
            const ordered = getOrderedIds(wOrderMap[wid], set);
            wifeMarriages.set(wid, ordered);
            if (ordered.length) lastMarriageOfWife.set(wid, ordered[ordered.length - 1]);
        }

        // Build adjacency for shortest-path Find Link
        const adj = new Map();
        allPeople.forEach(p => adj.set(p.id, []));
        const pushAdj = (fromId, toId, relation, meta = null) => {
            if (!fromId || !toId || fromId === toId || !adj.has(fromId) || !adj.has(toId)) return;
            const list = adj.get(fromId);
            if (!list.some(it => it.id === toId)) {
                list.push({ id: toId, relation, meta });
            }
        };
        for (const m of marriageById.values()) {
            const h = byPersonId.get(m.husbandId);
            const w = byPersonId.get(m.wifeId);
            pushAdj(h.id, w.id, 'WIFE', { type: 'marriage', marriageId: m.id });
            pushAdj(w.id, h.id, 'HUSBAND', { type: 'marriage', marriageId: m.id });
            for (const cid of m.children || []) {
                const c = byPersonId.get(cid);
                if (!c) continue;
                const kidRel = c.gender === 'M' ? 'SON' : (c.gender === 'F' ? 'DAUGHTER' : 'CHILD');
                pushAdj(h.id, c.id, kidRel, { type: 'child', marriageId: m.id });
                pushAdj(c.id, h.id, 'FATHER', { type: 'child', marriageId: m.id });
                pushAdj(w.id, c.id, kidRel, { type: 'child', marriageId: m.id });
                pushAdj(c.id, w.id, 'MOTHER', { type: 'child', marriageId: m.id });
            }
        }

        // Identify married daughters (have parent marriage AND >=1 marriage of their own)
        const isMarriedDaughter = (pid) => {
            const p = byPersonId.get(pid);
            return !!(p && p.gender === 'F' && parentMarriageOf.has(pid) && (wifeMarriages.get(pid) || []).length > 0);
        };

        // Helper: visual node ID for a marriage's wife slot
        const wifeVNodeId = (mid) => {
            const m = marriageById.get(mid);
            if (!m) return null;
            return lastMarriageOfWife.get(m.wifeId) === mid ? `person:${m.wifeId}` : `wife-ph:${mid}`;
        };

        // Helper: visual node ID for a child inside its parents' marriage
        const childVNodeId = (cid) => {
            return isMarriedDaughter(cid) ? `daughter-ph:${cid}` : `person:${cid}`;
        };

        // Determine branch roots (exact order from db.branches)
        const rootIds = [];
        const rootSeen = new Set();
        const branchMeta = new Map();
        for (const br of branchesList) {
            if (!byPersonId.has(br.rootId) || rootSeen.has(br.rootId)) continue;
            if (parentMarriageOf.has(br.rootId)) continue;
            const p = byPersonId.get(br.rootId);
            if (p.gender === 'F' && (wifeMarriages.get(br.rootId) || []).length > 0) continue;
            rootIds.push(br.rootId);
            rootSeen.add(br.rootId);
            branchMeta.set(br.rootId, br);
        }
        // Fallback safety for any missed unparented root
        for (const p of allPeople) {
            if (rootSeen.has(p.id) || parentMarriageOf.has(p.id)) continue;
            if (p.gender === 'F' && (wifeMarriages.get(p.id) || []).length > 0) continue;
            rootIds.push(p.id);
            rootSeen.add(p.id);
            branchMeta.set(p.id, { id: `b_${p.id}`, rootId: p.id, label: 'New Branch', pinnedGen: null });
        }

        // Compute exact generation for every person.
        // By default there are no cross-generation marriages:
        //   - Every child (including married daughters) is +1 generation from father.
        //   - Every husband and wife share the same generation (delta: 0).
        const personGen = new Map();
        const anchorAdj = new Map(); // personId -> [{ id, delta }]
        const ensureAdj = (id) => { if (!anchorAdj.has(id)) anchorAdj.set(id, []); return anchorAdj.get(id); };

        for (const m of marriageById.values()) {
            // Husband and wife belong to the same generation column by default.
            ensureAdj(m.husbandId).push({ id: m.wifeId, delta: 0 });
            ensureAdj(m.wifeId).push({ id: m.husbandId, delta: 0 });

            // Every child (including married daughters) is +1 from father.
            for (const cid of m.children || []) {
                if (!byPersonId.has(cid)) continue;
                ensureAdj(m.husbandId).push({ id: cid, delta: 1 });
                ensureAdj(cid).push({ id: m.husbandId, delta: -1 });
            }
        }

        // BFS solve connected components of anchorAdj
        const visited = new Set();
        for (const p of allPeople) {
            if (visited.has(p.id)) continue;
            const comp = [];
            const rel = new Map([[p.id, 0]]);
            const queue = [p.id];
            visited.add(p.id);

            while (queue.length) {
                const u = queue.shift();
                comp.push(u);
                const ru = rel.get(u);
                for (const nb of anchorAdj.get(u) || []) {
                    if (!rel.has(nb.id)) {
                        rel.set(nb.id, ru + nb.delta);
                        visited.add(nb.id);
                        queue.push(nb.id);
                    }
                }
            }

            // Respect pinnedGen if any root in this component has one!
            let anchorShift = null;
            for (const id of comp) {
                const bm = branchMeta.get(id);
                if (bm && Number.isFinite(bm.pinnedGen)) {
                    const candidate = bm.pinnedGen - rel.get(id);
                    if (anchorShift === null) anchorShift = candidate;
                }
            }
            const minRel = Math.min(...comp.map(id => rel.get(id)));
            const shift = anchorShift !== null ? anchorShift : -minRel;
            for (const id of comp) {
                personGen.set(id, rel.get(id) + shift);
            }
        }

        // Normalize so minimum generation across entire world is 0
        let globalMinGen = Infinity;
        let globalMaxGen = -Infinity;
        for (const g of personGen.values()) {
            if (g < globalMinGen) globalMinGen = g;
            if (g > globalMaxGen) globalMaxGen = g;
        }
        // Also consider married-daughter placeholders (father's gen + 1)
        const daughterPlaceholderGen = new Map();
        for (const p of allPeople) {
            if (isMarriedDaughter(p.id)) {
                const pm = marriageById.get(parentMarriageOf.get(p.id));
                const g = (personGen.get(pm.husbandId) || 0) + 1;
                daughterPlaceholderGen.set(p.id, g);
                if (g < globalMinGen) globalMinGen = g;
                if (g > globalMaxGen) globalMaxGen = g;
            }
        }
        if (!isFinite(globalMinGen)) {
            globalMinGen = 0;
            globalMaxGen = 0;
        }
        const genOffsetShift = -globalMinGen;
        if (genOffsetShift !== 0) {
            for (const [id, g] of personGen.entries()) personGen.set(id, g + genOffsetShift);
            for (const [id, g] of daughterPlaceholderGen.entries()) daughterPlaceholderGen.set(id, g + genOffsetShift);
        }
        const colCount = Math.max(1, globalMaxGen - globalMinGen + 1);

        // Compute X coordinate of every generation column's left & right sub-column
        const colLeftX = [];
        const colRightX = [];
        const colX = [];
        let cursorX = PAD_LEFT;
        for (let g = 0; g < colCount; g++) {
            colX[g] = cursorX;
            colLeftX[g] = cursorX;
            colRightX[g] = cursorX + BLOCK_W + SPOUSE_GAP;
            cursorX += GEN_COL_W + COL_GAP;
        }

        // Recursive vertical measurement & placement
        const vnodes = new Map(); // vnodeId -> visual node record
        const vnodesByPerson = new Map(); // personId -> [vnodeId...]
        const addVNode = (node) => {
            vnodes.set(node.id, node);
            if (!vnodesByPerson.has(node.personId)) vnodesByPerson.set(node.personId, []);
            vnodesByPerson.get(node.personId).push(node.id);
        };

        const subtreeHeightCache = new Map();
        const marriageBandCache = new Map();

        function measureMarriageBand(mid) {
            if (marriageBandCache.has(mid)) return marriageBandCache.get(mid);
            const m = marriageById.get(mid);
            const kids = (m.children || []).filter(cid => byPersonId.has(cid));
            let kidsH = 0;
            kids.forEach((cid, idx) => {
                if (idx > 0) kidsH += ROW_GAP;
                kidsH += measureAnchorSubtree(cid);
            });
            const h = Math.max(BLOCK_H, kidsH);
            marriageBandCache.set(mid, h);
            return h;
        }

        function measureAnchorSubtree(pid) {
            if (subtreeHeightCache.has(pid)) return subtreeHeightCache.get(pid);
            // A married daughter inside her father's subtree is strictly a leaf placeholder
            if (isMarriedDaughter(pid)) {
                subtreeHeightCache.set(pid, BLOCK_H);
                return BLOCK_H;
            }
            const p = byPersonId.get(pid);
            if (!p || p.gender !== 'M') {
                subtreeHeightCache.set(pid, BLOCK_H);
                return BLOCK_H;
            }
            const mids = husbandMarriages.get(pid) || [];
            if (!mids.length) {
                subtreeHeightCache.set(pid, BLOCK_H);
                return BLOCK_H;
            }
            let total = 0;
            mids.forEach((mid, idx) => {
                if (idx > 0) total += WIFE_GAP;
                total += measureMarriageBand(mid);
            });
            const h = Math.max(BLOCK_H, total);
            subtreeHeightCache.set(pid, h);
            return h;
        }

        // Domain bounding boxes for drag reordering (siblings, wives, branches)
        const siblingDomains = new Map(); // marriageId -> [{ childId, vnodeId, y, h }]
        const wifeDomains = new Map();    // husbandId -> [{ marriageId, vnodeId, y, h }]
        const branchDomains = [];         // [{ rootId, y, h, gen, label }]

        function placeAnchorSubtree(pid, topY, forcedGen, parentMarriageId = null, siblingIndex = 0) {
            const p = byPersonId.get(pid);
            const g = forcedGen !== undefined ? forcedGen : (personGen.get(pid) || 0);

            // Married daughter placeholder (leaf in father's plane)
            if (parentMarriageId && isMarriedDaughter(pid)) {
                const phG = daughterPlaceholderGen.get(pid) ?? g;
                const vId = `daughter-ph:${pid}`;
                const wHist = wifeMarriages.get(pid) || [];
                const firstM = wHist.length ? marriageById.get(wHist[0]) : null;
                const customLabel = String(daughterStatusMap[pid] || '').trim();
                const displayText = customLabel || (firstM && firstM.year ? firstM.year : 'Married');
                addVNode({
                    id: vId,
                    kind: 'daughter-ph',
                    personId: pid,
                    person: p,
                    marriageId: firstM ? firstM.id : null,
                    parentMarriageId,
                    siblingIndex,
                    placeholderText: displayText,
                    customStatus: customLabel,
                    defaultText: (firstM && firstM.year ? firstM.year : 'Married'),
                    x: colLeftX[phG],
                    y: topY,
                    w: BLOCK_W,
                    h: BLOCK_H,
                    gen: phG,
                    subCol: 'left'
                });
                return { bottomY: topY + BLOCK_H, centerY: topY + BLOCK_H / 2, vId };
            }

            // Unmarried / leaf / unknown / unlinked woman
            const mids = p.gender === 'M' ? (husbandMarriages.get(pid) || []) : [];
            if (!mids.length) {
                const vId = `person:${pid}`;
                addVNode({
                    id: vId,
                    kind: 'person',
                    personId: pid,
                    person: p,
                    parentMarriageId,
                    siblingIndex,
                    isBranchHead: branchMeta.has(pid),
                    isUnlinked: !parentMarriageId && (wifeMarriages.get(pid) || []).length === 0,
                    x: colLeftX[g],
                    y: topY,
                    w: BLOCK_W,
                    h: BLOCK_H,
                    gen: g,
                    subCol: 'left'
                });
                return { bottomY: topY + BLOCK_H, centerY: topY + BLOCK_H / 2, vId };
            }

            // Male with 1+ marriages
            const subH = measureAnchorSubtree(pid);
            let curY = topY;
            const wifeCenters = [];
            const wifeEntries = [];

            mids.forEach((mid, wIdx) => {
                if (wIdx > 0) curY += WIFE_GAP;
                const m = marriageById.get(mid);
                const wifePerson = byPersonId.get(m.wifeId);
                const bandH = measureMarriageBand(mid);
                const kids = (m.children || []).filter(cid => byPersonId.has(cid));

                let kidsTotalH = 0;
                kids.forEach((cid, kIdx) => {
                    if (kIdx > 0) kidsTotalH += ROW_GAP;
                    kidsTotalH += measureAnchorSubtree(cid);
                });

                let kidCursorY = curY + Math.max(0, (bandH - kidsTotalH) / 2);
                const kidCenters = [];
                const sibEntries = [];
                kids.forEach((cid, kIdx) => {
                    if (kIdx > 0) kidCursorY += ROW_GAP;
                    const kh = measureAnchorSubtree(cid);
                    const placed = placeAnchorSubtree(cid, kidCursorY, g + 1, mid, kIdx);
                    kidCenters.push(placed.centerY);
                    sibEntries.push({
                        childId: cid,
                        vnodeId: placed.vId,
                        y: kidCursorY,
                        h: kh,
                        centerY: placed.centerY
                    });
                    kidCursorY += kh;
                });
                if (sibEntries.length) siblingDomains.set(mid, sibEntries);

                const wifeCenterY = kidCenters.length
                    ? (Math.min(...kidCenters) + Math.max(...kidCenters)) / 2
                    : curY + bandH / 2;
                const wifeY = Math.max(curY, Math.min(curY + bandH - BLOCK_H, wifeCenterY - BLOCK_H / 2));

                const isRealWife = lastMarriageOfWife.get(m.wifeId) === mid;
                const wVId = isRealWife ? `person:${m.wifeId}` : `wife-ph:${mid}`;
                const customLabel = String(m.placeholderStatus || '').trim();
                addVNode({
                    id: wVId,
                    kind: isRealWife ? 'person' : 'wife-ph',
                    personId: m.wifeId,
                    person: wifePerson,
                    marriageId: mid,
                    husbandId: pid,
                    wifeIndex: wIdx,
                    wifeCount: mids.length,
                    placeholderText: isRealWife ? '' : (customLabel || 'Remarried'),
                    customStatus: customLabel,
                    defaultText: 'Remarried',
                    x: colRightX[g],
                    y: wifeY,
                    w: BLOCK_W,
                    h: BLOCK_H,
                    gen: g,
                    subCol: 'right'
                });
                wifeCenters.push(wifeY + BLOCK_H / 2);
                wifeEntries.push({
                    marriageId: mid,
                    vnodeId: wVId,
                    y: wifeY,
                    h: BLOCK_H,
                    centerY: wifeY + BLOCK_H / 2
                });

                curY += bandH;
            });

            wifeDomains.set(pid, wifeEntries);

            const myCenterY = (Math.min(...wifeCenters) + Math.max(...wifeCenters)) / 2;
            const myY = Math.max(topY, Math.min(topY + subH - BLOCK_H, myCenterY - BLOCK_H / 2));
            const vId = `person:${pid}`;
            addVNode({
                id: vId,
                kind: 'person',
                personId: pid,
                person: p,
                parentMarriageId,
                siblingIndex,
                isBranchHead: branchMeta.has(pid),
                isUnlinked: false,
                x: colLeftX[g],
                y: myY,
                w: BLOCK_W,
                h: BLOCK_H,
                gen: g,
                subCol: 'left'
            });
            return { bottomY: topY + subH, centerY: myY + BLOCK_H / 2, vId };
        }

        // Lay out branches vertically in exact db.branches order
        const branchMarkers = [];
        let worldY = PAD_TOP;
        rootIds.forEach((rootId, idx) => {
            if (idx > 0) worldY += BRANCH_GAP;
            const topY = worldY;
            const g = personGen.get(rootId) || 0;
            const rh = measureAnchorSubtree(rootId);
            placeAnchorSubtree(rootId, topY, g, null, 0);
            const rootNode = vnodes.get(`person:${rootId}`);
            const meta = branchMeta.get(rootId);
            branchMarkers.push({
                rootId,
                label: meta && meta.label ? meta.label : 'New Branch',
                x: rootNode.x,
                y: rootNode.y,
                topY,
                h: rh,
                gen: g
            });
            branchDomains.push({
                rootId,
                vnodeId: rootNode.id,
                y: topY,
                h: rh,
                centerY: rootNode.y + BLOCK_H / 2,
                gen: g,
                index: idx
            });
            worldY += rh;
        });

        // Build all visual connection edges!
        // Edge kinds:
        //   - 'spouse'              : husband right -> wife slot left (Red; solid if real wife, dashed if wife-ph)
        //   - 'child'               : wife slot right -> child/daughter-ph left (Blue/Violet/Brown; solid)
        //   - 'daughter-transition' : daughter-ph right -> first wife slot left (Violet dashed)
        //   - 'remarried-chain'     : wife slot i LEFT -> wife slot i+1 LEFT (Darker red dashed — entry-to-entry!)
        const edges = [];
        const edgeById = new Map();
        const addEdge = (edge) => {
            edges.push(edge);
            edgeById.set(edge.id, edge);
        };

        for (const m of marriageById.values()) {
            const hV = vnodes.get(`person:${m.husbandId}`);
            const wVId = wifeVNodeId(m.id);
            const wV = vnodes.get(wVId);
            if (hV && wV) {
                const isRealWife = wV.kind === 'person';
                addEdge({
                    id: `sp:${m.id}`,
                    kind: 'spouse',
                    marriageId: m.id,
                    husbandId: m.husbandId,
                    wifeId: m.wifeId,
                    fromV: hV.id,
                    toV: wV.id,
                    colorKey: 'spouse',
                    dashed: !isRealWife,
                    sx: hV.x + hV.w,
                    sy: hV.y + hV.h / 2,
                    ex: wV.x,
                    ey: wV.y + wV.h / 2,
                    deletable: true
                });
            }

            if (wV) {
                for (const cid of m.children || []) {
                    const cVId = childVNodeId(cid);
                    const cV = vnodes.get(cVId);
                    if (!cV) continue;
                    const cp = byPersonId.get(cid);
                    addEdge({
                        id: `ch:${m.id}:${cid}`,
                        kind: 'child',
                        marriageId: m.id,
                        motherId: m.wifeId,
                        fatherId: m.husbandId,
                        childId: cid,
                        fromV: wV.id,
                        toV: cV.id,
                        colorKey: genderClass(cp.gender),
                        dashed: false,
                        sx: wV.x + wV.w,
                        sy: wV.y + wV.h / 2,
                        ex: cV.x,
                        ey: cV.y + cV.h / 2,
                        deletable: true
                    });
                }
            }
        }

        // Daughter transition edges & remarried-wife entry-to-entry chain edges
        const internalEdgesByPerson = new Map();
        const addInternalEdge = (pid, eid) => {
            if (!internalEdgesByPerson.has(pid)) internalEdgesByPerson.set(pid, []);
            internalEdgesByPerson.get(pid).push(eid);
        };

        for (const p of allPeople) {
            if (p.gender !== 'F') continue;
            const wHist = wifeMarriages.get(p.id) || [];
            if (!wHist.length) continue;

            if (isMarriedDaughter(p.id)) {
                const ph = vnodes.get(`daughter-ph:${p.id}`);
                const firstWifeSlot = vnodes.get(wifeVNodeId(wHist[0]));
                if (ph && firstWifeSlot) {
                    const eid = `dt:${p.id}`;
                    addEdge({
                        id: eid,
                        kind: 'daughter-transition',
                        personId: p.id,
                        marriageId: wHist[0],
                        fromV: ph.id,
                        toV: firstWifeSlot.id,
                        colorKey: 'female',
                        dashed: true,
                        sx: ph.x + ph.w,
                        sy: ph.y + ph.h / 2,
                        ex: firstWifeSlot.x,
                        ey: firstWifeSlot.y + firstWifeSlot.h / 2,
                        deletable: false
                    });
                    addInternalEdge(p.id, eid);
                }
            }

            if (wHist.length >= 2) {
                for (let i = 0; i < wHist.length - 1; i++) {
                    const vA = vnodes.get(wifeVNodeId(wHist[i]));
                    const vB = vnodes.get(wifeVNodeId(wHist[i + 1]));
                    if (!vA || !vB) continue;
                    const eid = `rc:${p.id}:${i}`;
                    addEdge({
                        id: eid,
                        kind: 'remarried-chain',
                        personId: p.id,
                        fromMarriageId: wHist[i],
                        toMarriageId: wHist[i + 1],
                        fromV: vA.id,
                        toV: vB.id,
                        colorKey: 'remarried',
                        dashed: true,
                        sx: vA.x,
                        sy: vA.y + vA.h / 2,
                        ex: vB.x,
                        ey: vB.y + vB.h / 2,
                        deletable: false
                    });
                    addInternalEdge(p.id, eid);
                }
            }
        }

        // Compute tight world bounds
        let maxX = PAD_LEFT + GEN_COL_W;
        let maxY = PAD_TOP + BLOCK_H;
        for (const node of vnodes.values()) {
            if (node.x + node.w > maxX) maxX = node.x + node.w;
            if (node.y + node.h > maxY) maxY = node.y + node.h;
        }
        const worldWidth = maxX + PAD_RIGHT;
        const worldHeight = maxY + PAD_BOTTOM;

        // Generation lanes (plus phantom left/right column coordinates for dragging)
        const lanes = [];
        for (let g = 0; g < colCount; g++) {
            lanes.push({
                gen: g,
                label: `Gen ${ROMAN[g] || g + 1}`,
                x: colX[g] - 12,
                width: GEN_COL_W + 24,
                colLeftX: colLeftX[g],
                colRightX: colRightX[g],
                centerX: colX[g] + GEN_COL_W / 2
            });
        }
        const phantomLanes = [
            {
                gen: -1,
                label: 'New Gen',
                x: colX[0] - COL_GAP - GEN_COL_W - 12,
                width: GEN_COL_W + 24,
                centerX: colX[0] - COL_GAP - GEN_COL_W / 2
            },
            {
                gen: colCount,
                label: `Gen ${ROMAN[colCount] || colCount + 1}`,
                x: colX[colCount - 1] + GEN_COL_W + COL_GAP - 12,
                width: GEN_COL_W + 24,
                centerX: colX[colCount - 1] + GEN_COL_W + COL_GAP + GEN_COL_W / 2
            }
        ];

        // --------------------------------------------------------------------
        // Search index
        // --------------------------------------------------------------------
        const searchEntries = allPeople
            .filter(p => !p.isAnon)
            .map(person => ({
                person,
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
                const nameMatch = entry.nameLower && pattern.test(entry.nameLower);
                const nickMatch = entry.nickLower && pattern.test(entry.nickLower);
                if (!nameMatch && !nickMatch) continue;
                let rank = 4;
                if (entry.nameLower === lower || entry.nickLower === lower) rank = 0;
                else if (entry.nameLower.startsWith(lower)) rank = 1;
                else if (entry.nickLower.startsWith(lower)) rank = 2;
                else if (entry.nameLower.split(/\s+/).some(part => part.startsWith(lower))) rank = 3;
                scored.push({ person: entry.person, rank });
            }
            scored.sort((a, b) => a.rank - b.rank || primaryName(a.person).localeCompare(primaryName(b.person)));
            return { results: scored.slice(0, limit).map(s => s.person), total: scored.length };
        }

        // --------------------------------------------------------------------
        // Exact Recursive Highlighting (Yellow = Own Tree, Red = Spouse Lineage)
        // Yellow ALWAYS takes precedence over Red!
        // --------------------------------------------------------------------
        function getSelectionGraph(personId) {
            const focusPerson = byPersonId.get(personId);
            if (!focusPerson) return null;

            const focusVNodes = new Set(vnodesByPerson.get(personId) || []);
            const yellowNodes = new Set();
            const yellowEdges = new Set();
            const redNodes = new Set();
            const redEdges = new Set();
            const ancestorPeople = new Set();
            const descendantPeople = new Set();

            const markNode = (vId, color) => {
                if (!vId || !vnodes.has(vId)) return;
                if (color === 'yellow') {
                    yellowNodes.add(vId);
                    redNodes.delete(vId);
                } else if (!yellowNodes.has(vId)) {
                    redNodes.add(vId);
                }
            };

            const markEdge = (eId, color) => {
                if (!eId || !edgeById.has(eId)) return;
                if (color === 'yellow') {
                    yellowEdges.add(eId);
                    redEdges.delete(eId);
                } else if (!yellowEdges.has(eId)) {
                    redEdges.add(eId);
                }
            };

            const markAllOfPerson = (pid, color) => {
                for (const vId of vnodesByPerson.get(pid) || []) markNode(vId, color);
                for (const eId of internalEdgesByPerson.get(pid) || []) markEdge(eId, color);
            };

            const visitedAnc = { yellow: new Set(), red: new Set() };
            const visitedDesc = { yellow: new Set(), red: new Set() };

            // Walk UP to parents (father & mother ONLY — NOT other wives of father!)
            function walkAncestors(pid, color, isDirectLineageOfFocus = false) {
                if (visitedAnc[color].has(pid)) return;
                visitedAnc[color].add(pid);
                if (color === 'red' && visitedAnc.yellow.has(pid)) return;

                const pmId = parentMarriageOf.get(pid);
                if (!pmId) return;
                const pm = marriageById.get(pmId);
                const motherSlot = wifeVNodeId(pmId);
                const childSlot = childVNodeId(pid);

                // Edge mother -> child & father -> mother
                markEdge(`ch:${pmId}:${pid}`, color);
                markEdge(`sp:${pmId}`, color);
                markNode(childSlot, color);
                markNode(`person:${pm.husbandId}`, color);
                markNode(motherSlot, color);

                // For mother, also light her chain back to daughter-ph & real block so her path stays connected
                // without pulling in her other husbands!
                markAllOfPerson(pm.wifeId, color);

                if (isDirectLineageOfFocus) {
                    ancestorPeople.add(pm.husbandId);
                    ancestorPeople.add(pm.wifeId);
                }

                walkAncestors(pm.husbandId, color, isDirectLineageOfFocus);
                walkAncestors(pm.wifeId, color, isDirectLineageOfFocus);
            }

            // Walk DOWN children recursively
            function walkDescendants(pid, color, isFocusRoot = false) {
                if (visitedDesc[color].has(pid)) return;
                visitedDesc[color].add(pid);
                if (color === 'red' && visitedDesc.yellow.has(pid)) return;

                const p = byPersonId.get(pid);
                if (!p) return;

                if (p.gender === 'M') {
                    const mids = husbandMarriages.get(pid) || [];
                    for (const mid of mids) {
                        const m = marriageById.get(mid);
                        const wSlot = wifeVNodeId(mid);
                        // For the focus person itself, direct spouses & spouse edges glow RED in Phase 2!
                        // For descendants (and spouse-lineage walk), spouses glow in current color.
                        // Do NOT pull in placeholders of wives of descendants connecting to other branches.
                        if (!isFocusRoot) {
                            markEdge(`sp:${mid}`, color);
                            markNode(wSlot, color);
                        }
                        for (const cid of m.children || []) {
                            markEdge(`ch:${mid}:${cid}`, color);
                            const cSlot = childVNodeId(cid);
                            markNode(cSlot, color);
                            if (isFocusRoot) descendantPeople.add(cid);
                            // If child is a married daughter, also light her real block + transition/chain
                            if (isMarriedDaughter(cid)) {
                                markAllOfPerson(cid, color);
                            }
                            walkDescendants(cid, color, false);
                            // Also collect deeper descendants for count when walking from focus root
                            if (color === 'yellow' && !isFocusRoot) descendantPeople.add(cid);
                        }
                    }
                } else if (p.gender === 'F') {
                    const wHist = wifeMarriages.get(pid) || [];
                    const lastMid = wHist.length ? wHist[wHist.length - 1] : null;
                    for (const mid of wHist) {
                        const m = marriageById.get(mid);
                        const hasKids = (m.children || []).length > 0;
                        // Female descendant: glow her last husband + any husband she had children with + all children
                        if (mid === lastMid || hasKids) {
                            const wSlot = wifeVNodeId(mid);
                            if (!isFocusRoot) {
                                markNode(wSlot, color);
                                markEdge(`sp:${mid}`, color);
                                markNode(`person:${m.husbandId}`, color);
                            }
                            for (const cid of m.children || []) {
                                markEdge(`ch:${mid}:${cid}`, color);
                                markNode(childVNodeId(cid), color);
                                if (color === 'yellow') descendantPeople.add(cid);
                                if (isMarriedDaughter(cid)) {
                                    markAllOfPerson(cid, color);
                                }
                                walkDescendants(cid, color, false);
                            }
                        }
                    }
                }
            }

            // Phase 1: Focus person + all their placeholders + internal edges -> YELLOW
            markAllOfPerson(personId, 'yellow');
            walkAncestors(personId, 'yellow', true);
            walkDescendants(personId, 'yellow', true);

            // Recompute exact unique descendant count reachable in focus person's downward tree
            const descVisited = new Set();
            const countDesc = (pid) => {
                const mids = byPersonId.get(pid)?.gender === 'M'
                    ? (husbandMarriages.get(pid) || [])
                    : (wifeMarriages.get(pid) || []);
                for (const mid of mids) {
                    for (const cid of marriageById.get(mid).children || []) {
                        if (!descVisited.has(cid)) {
                            descVisited.add(cid);
                            countDesc(cid);
                        }
                    }
                }
            };
            countDesc(personId);
            const ancVisited = new Set();
            const countAnc = (pid) => {
                const pmId = parentMarriageOf.get(pid);
                if (!pmId) return;
                const pm = marriageById.get(pmId);
                for (const par of [pm.husbandId, pm.wifeId]) {
                    if (!ancVisited.has(par)) {
                        ancVisited.add(par);
                        countAnc(par);
                    }
                }
            };
            countAnc(personId);

            // Phase 2: All direct spouses of focus person (and ALL their placeholders + ancestors + descendants) -> RED
            const directMids = focusPerson.gender === 'M'
                ? (husbandMarriages.get(personId) || [])
                : (focusPerson.gender === 'F' ? (wifeMarriages.get(personId) || []) : []);

            for (const mid of directMids) {
                const m = marriageById.get(mid);
                const spId = focusPerson.gender === 'M' ? m.wifeId : m.husbandId;
                markEdge(`sp:${mid}`, 'red');
                markAllOfPerson(spId, 'red');
                walkAncestors(spId, 'red', false);
                walkDescendants(spId, 'red', false);
            }

            const highlightedVNodes = new Set([...yellowNodes, ...redNodes]);
            const highlightedEdges = new Set([...yellowEdges, ...redEdges]);

            const spouseCount = directMids.length;
            const pmIdForSib = parentMarriageOf.get(personId);
            const siblingCount = pmIdForSib
                ? Math.max(0, (marriageById.get(pmIdForSib).children || []).length - 1)
                : 0;

            return {
                focusPersonId: personId,
                focusVNodes,
                yellowNodes,
                yellowEdges,
                redNodes,
                redEdges,
                highlightedVNodes,
                highlightedEdges,
                ancestorCount: ancVisited.size,
                descendantCount: descVisited.size,
                spouseCount,
                siblingCount
            };
        }

        // --------------------------------------------------------------------
        // BFS Shortest Path Finder (Find Link)
        // --------------------------------------------------------------------
        function findShortestPath(fromId, toId) {
            if (!byPersonId.has(fromId) || !byPersonId.has(toId)) return null;
            if (fromId === toId) {
                return {
                    hops: [{ id: fromId, person: byPersonId.get(fromId), relation: null, prevId: null }],
                    vnodeIds: new Set(vnodesByPerson.get(fromId) || []),
                    edgeIds: new Set(internalEdgesByPerson.get(fromId) || [])
                };
            }

            const prev = new Map([[fromId, null]]);
            const queue = [fromId];
            let found = false;

            while (queue.length && !found) {
                const cur = queue.shift();
                for (const nb of adj.get(cur) || []) {
                    if (prev.has(nb.id)) continue;
                    prev.set(nb.id, { from: cur, relation: nb.relation, meta: nb.meta });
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
                    prevId: step ? step.from : null,
                    meta: step ? step.meta : null
                });
                cursor = step ? step.from : null;
            }
            hops.reverse();

            // Map hops onto exact v2 visual nodes & edges
            const vnodeIds = new Set();
            const edgeIds = new Set();
            hops.forEach(hop => {
                for (const vId of vnodesByPerson.get(hop.id) || []) vnodeIds.add(vId);
                for (const eId of internalEdgesByPerson.get(hop.id) || []) edgeIds.add(eId);
            });
            for (let i = 1; i < hops.length; i++) {
                const meta = hops[i].meta;
                const aId = hops[i - 1].id;
                const bId = hops[i].id;
                if (!meta) continue;
                if (meta.type === 'marriage') {
                    edgeIds.add(`sp:${meta.marriageId}`);
                } else if (meta.type === 'child') {
                    const m = marriageById.get(meta.marriageId);
                    if (m) {
                        const childId = m.children.includes(aId) ? aId : bId;
                        edgeIds.add(`ch:${meta.marriageId}:${childId}`);
                        edgeIds.add(`sp:${meta.marriageId}`);
                        const wVId = wifeVNodeId(meta.marriageId);
                        if (wVId) vnodeIds.add(wVId);
                    }
                }
            }

            return { hops, vnodeIds, edgeIds };
        }

        function getRandomPersonId() {
            const named = allPeople.filter(p => !p.isAnon);
            const pool = named.length ? named : allPeople;
            if (!pool.length) return null;
            return pool[Math.floor(Math.random() * pool.length)].id;
        }

        function getVNodeBounds(vnodeSet) {
            let minX = Infinity, minY = Infinity, maxBX = -Infinity, maxBY = -Infinity;
            vnodeSet.forEach(vId => {
                const n = vnodes.get(vId);
                if (!n) return;
                if (n.x < minX) minX = n.x;
                if (n.y < minY) minY = n.y;
                if (n.x + n.w > maxBX) maxBX = n.x + n.w;
                if (n.y + n.h > maxBY) maxBY = n.y + n.h;
            });
            if (!isFinite(minX)) return null;
            return { x: minX, y: minY, width: maxBX - minX, height: maxBY - minY };
        }

        return {
            db,
            allPeople,
            byPersonId,
            marriages: marriageById,
            parentMarriageOf,
            husbandMarriages,
            wifeMarriages,
            lastMarriageOfWife,
            isMarriedDaughter,
            personGen,
            daughterPlaceholderGen,
            vnodes,
            vnodesByPerson,
            edges,
            edgeById,
            lanes,
            phantomLanes,
            branchMarkers,
            siblingDomains,
            wifeDomains,
            branchDomains,
            colCount,
            worldWidth,
            worldHeight,
            BLOCK_W,
            BLOCK_H,
            SPOUSE_GAP,
            GEN_COL_W,
            COL_GAP,
            searchPeople,
            getSelectionGraph,
            findShortestPath,
            getRandomPersonId,
            getVNodeBounds,
            stats: {
                people: allPeople.length,
                anonymous: allPeople.filter(p => p.isAnon).length,
                marriages: marriageById.size,
                branches: branchMarkers.length,
                generations: colCount
            }
        };
    }

    // ------------------------------------------------------------------------
    // Deterministic Balanced Branch Reorder Optimizer (zero AI)
    // Minimizes total dashed line length while penalizing extreme outliers
    // via a blended objective: mean + rms + 0.15 * max.
    // ------------------------------------------------------------------------
    function computeBalancedBranchOrder(graph) {
        const domains = graph.branchDomains || [];
        const n = domains.length;
        if (n < 2) return null;

        const rootIds = domains.map(d => d.rootId);
        const rootToIdx = new Map(rootIds.map((rid, idx) => [rid, idx]));
        const heights = domains.map(d => d.h);

        // Map every vnode to its owning branch index and relative Y offset inside that branch
        const vnodeBranchInfo = new Map();
        graph.vnodes.forEach(node => {
            const cy = node.y + node.h / 2;
            let bestIdx = -1;
            for (let i = 0; i < n; i++) {
                const d = domains[i];
                if (node.y >= d.y - 1 && node.y + node.h <= d.y + d.h + 1) {
                    bestIdx = i;
                    break;
                }
            }
            if (bestIdx === -1) {
                let bestDist = Infinity;
                for (let i = 0; i < n; i++) {
                    const dist = Math.abs(domains[i].centerY - cy);
                    if (dist < bestDist) {
                        bestDist = dist;
                        bestIdx = i;
                    }
                }
            }
            if (bestIdx >= 0) {
                vnodeBranchInfo.set(node.id, {
                    bIdx: bestIdx,
                    relY: cy - domains[bestIdx].y,
                    x: node.x + (node.subCol === 'right' ? 0 : node.w)
                });
            }
        });

        // Collect all cross-branch dashed edges (daughter-transition + remarried-chain)
        const dashedEdges = [];
        graph.edges.forEach(edge => {
            if (edge.kind !== 'daughter-transition' && edge.kind !== 'remarried-chain') return;
            const a = vnodeBranchInfo.get(edge.fromV);
            const b = vnodeBranchInfo.get(edge.toV);
            if (!a || !b || a.bIdx === b.bIdx) return;
            dashedEdges.push({
                aIdx: a.bIdx,
                aRelY: a.relY,
                bIdx: b.bIdx,
                bRelY: b.relY,
                dx: edge.ex - edge.sx
            });
        });

        const m = dashedEdges.length;
        if (!m) return null;

        // Flatten branch & edge data into typed arrays for cache-friendly, zero-alloc evaluation
        const heightArr = Float64Array.from(heights);
        const edgeAIdx = new Int32Array(m);
        const edgeBIdx = new Int32Array(m);
        const edgeARelY = new Float64Array(m);
        const edgeBRelY = new Float64Array(m);
        const edgeDxSq = new Float64Array(m);
        const deg = new Int32Array(n);
        for (let i = 0; i < m; i++) {
            const e = dashedEdges[i];
            edgeAIdx[i] = e.aIdx;
            edgeBIdx[i] = e.bIdx;
            edgeARelY[i] = e.aRelY;
            edgeBRelY[i] = e.bRelY;
            edgeDxSq[i] = e.dx * e.dx;
            deg[e.aIdx]++;
            deg[e.bIdx]++;
        }

        // Anti-sacrificial distance objective (all terms in pixels):
        //   score = mean + 0.8 * rms + 0.4 * l4 + 0.35 * maxLen
        // - mean keeps total distance and average individual line length minimal.
        // - rms (L2) and l4 (L4) superlinearly penalize elongating any subset of lines.
        // - 0.35 * maxLen strongly caps the single worst line so no line is sacrificed.
        const W_RMS = 0.8;
        const W_L4 = 0.4;
        const W_MAX = 0.35;

        const topBuffer = new Float64Array(n);
        const invM = 1 / m;

        function evaluateGlobal(order) {
            let y = 0;
            for (let pos = 0; pos < n; pos++) {
                const bIdx = order[pos];
                topBuffer[bIdx] = y;
                y += heightArr[bIdx] + BRANCH_GAP;
            }
            let sum = 0;
            let sumSq = 0;
            let sum4 = 0;
            let maxLenSq = 0;
            for (let i = 0; i < m; i++) {
                const dy = (topBuffer[edgeBIdx[i]] + edgeBRelY[i]) - (topBuffer[edgeAIdx[i]] + edgeARelY[i]);
                const lenSq = edgeDxSq[i] + dy * dy;
                sum += Math.sqrt(lenSq);
                sumSq += lenSq;
                sum4 += lenSq * lenSq;
                if (lenSq > maxLenSq) maxLenSq = lenSq;
            }
            const mean = sum * invM;
            const rms = Math.sqrt(sumSq * invM);
            const l4 = Math.sqrt(Math.sqrt(sum4 * invM));
            const maxLen = Math.sqrt(maxLenSq);
            const score = mean + W_RMS * rms + W_L4 * l4 + W_MAX * maxLen;
            return { score, total: sum, max: maxLen, rms, l4, mean };
        }

        const identity = new Int32Array(n);
        for (let i = 0; i < n; i++) identity[i] = i;
        const before = evaluateGlobal(identity);

        // Deterministic PRNG (Mulberry32) so results are 100% reproducible
        function makeRng(seed) {
            let a = seed >>> 0;
            return function() {
                a |= 0;
                a = (a + 0x6D2B79F5) | 0;
                let t = Math.imul(a ^ (a >>> 15), 1 | a);
                t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
                return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
            };
        }
        const rng = makeRng(20261226);

        // Decompose branches into connected components via union-find.
        // Moving unlinked branches outside and keeping each connected component contiguous
        // is strictly optimal (dead gaps between linked branches can only lengthen edges)
        // and dramatically shrinks the search space.
        const parent = new Int32Array(n);
        for (let i = 0; i < n; i++) parent[i] = i;
        function find(x) {
            while (parent[x] !== x) {
                parent[x] = parent[parent[x]];
                x = parent[x];
            }
            return x;
        }
        for (let i = 0; i < m; i++) {
            const ra = find(edgeAIdx[i]);
            const rb = find(edgeBIdx[i]);
            if (ra !== rb) parent[rb] = ra;
        }

        const compMap = new Map();
        const isolated = [];
        for (let i = 0; i < n; i++) {
            if (deg[i] === 0) {
                isolated.push(i);
                continue;
            }
            const r = find(i);
            let comp = compMap.get(r);
            if (!comp) {
                comp = { nodes: [], edges: [] };
                compMap.set(r, comp);
            }
            comp.nodes.push(i);
        }
        for (let i = 0; i < m; i++) {
            compMap.get(find(edgeAIdx[i])).edges.push(i);
        }

        // Optimize each connected component independently
        function optimizeComponent(nodes, edgeIds) {
            const cn = nodes.length;
            const cm = edgeIds.length;
            if (cn <= 2 || cm === 0) return nodes;

            const localOf = new Int32Array(n);
            localOf.fill(-1);
            const cHeight = new Float64Array(cn);
            for (let i = 0; i < cn; i++) {
                localOf[nodes[i]] = i;
                cHeight[i] = heightArr[nodes[i]];
            }

            const cA = new Int32Array(cm);
            const cB = new Int32Array(cm);
            const cARelY = new Float64Array(cm);
            const cBRelY = new Float64Array(cm);
            const cDxSq = new Float64Array(cm);
            const cDeg = new Int32Array(cn);
            for (let i = 0; i < cm; i++) {
                const ge = edgeIds[i];
                const la = localOf[edgeAIdx[ge]];
                const lb = localOf[edgeBIdx[ge]];
                cA[i] = la;
                cB[i] = lb;
                cARelY[i] = edgeARelY[ge];
                cBRelY[i] = edgeBRelY[ge];
                cDxSq[i] = edgeDxSq[ge];
                cDeg[la]++;
                cDeg[lb]++;
            }

            const invCm = 1 / cm;
            const cTop = new Float64Array(cn);
            const cTopEval = new Float64Array(cn);

            function evalComp(order) {
                let y = 0;
                for (let pos = 0; pos < cn; pos++) {
                    const b = order[pos];
                    cTopEval[b] = y;
                    y += cHeight[b] + BRANCH_GAP;
                }
                let sum = 0;
                let sumSq = 0;
                let sum4 = 0;
                let maxLenSq = 0;
                for (let i = 0; i < cm; i++) {
                    const dy = (cTopEval[cB[i]] + cBRelY[i]) - (cTopEval[cA[i]] + cARelY[i]);
                    const lenSq = cDxSq[i] + dy * dy;
                    sum += Math.sqrt(lenSq);
                    sumSq += lenSq;
                    sum4 += lenSq * lenSq;
                    if (lenSq > maxLenSq) maxLenSq = lenSq;
                }
                return (
                    sum * invCm +
                    W_RMS * Math.sqrt(sumSq * invCm) +
                    W_L4 * Math.sqrt(Math.sqrt(sum4 * invCm)) +
                    W_MAX * Math.sqrt(maxLenSq)
                );
            }

            // Exact global optimum via Heap's algorithm for tiny components (<= 5 branches -> <= 120 perms)
            if (cn <= 5) {
                const perm = new Int32Array(cn);
                const bestPerm = new Int32Array(cn);
                for (let i = 0; i < cn; i++) {
                    perm[i] = i;
                    bestPerm[i] = i;
                }
                let bestSc = evalComp(perm);
                const c = new Int32Array(cn);
                let idx = 0;
                while (idx < cn) {
                    if (c[idx] < idx) {
                        const swapIdx = (idx & 1) === 0 ? 0 : c[idx];
                        const t = perm[swapIdx];
                        perm[swapIdx] = perm[idx];
                        perm[idx] = t;
                        const sc = evalComp(perm);
                        if (sc < bestSc - 1e-6) {
                            bestSc = sc;
                            bestPerm.set(perm);
                        }
                        c[idx]++;
                        idx = 0;
                    } else {
                        c[idx] = 0;
                        idx++;
                    }
                }
                return Array.from(bestPerm, li => nodes[li]);
            }

            // CSR adjacency list for O(deg(u) + deg(v)) incremental swaps
            const incStart = new Int32Array(cn + 1);
            for (let i = 0; i < cn; i++) incStart[i + 1] = incStart[i] + cDeg[i];
            const incEdge = new Int32Array(cm * 2);
            const incWrite = new Int32Array(incStart.subarray(0, cn));
            for (let i = 0; i < cm; i++) {
                incEdge[incWrite[cA[i]]++] = i;
                incEdge[incWrite[cB[i]]++] = i;
            }

            const curDy = new Float64Array(cm);
            const curLen = new Float64Array(cm);
            const curLenSq = new Float64Array(cm);
            const curLen4 = new Float64Array(cm);
            const edgeStamp = new Int32Array(cm);
            let stampSeq = 0;

            function localSearch(startOrder) {
                const arr = new Int32Array(startOrder);
                let curScore = 0;
                let curSum = 0;
                let curSumSq = 0;
                let curSum4 = 0;
                let curMaxLenSq = 0;
                let curMaxEdge = 0;

                function syncState() {
                    let y = 0;
                    for (let pos = 0; pos < cn; pos++) {
                        const b = arr[pos];
                        cTop[b] = y;
                        y += cHeight[b] + BRANCH_GAP;
                    }
                    curSum = 0;
                    curSumSq = 0;
                    curSum4 = 0;
                    curMaxLenSq = 0;
                    curMaxEdge = 0;
                    for (let i = 0; i < cm; i++) {
                        const dy = (cTop[cB[i]] + cBRelY[i]) - (cTop[cA[i]] + cARelY[i]);
                        const lenSq = cDxSq[i] + dy * dy;
                        const len = Math.sqrt(lenSq);
                        const len4 = lenSq * lenSq;
                        curDy[i] = dy;
                        curLen[i] = len;
                        curLenSq[i] = lenSq;
                        curLen4[i] = len4;
                        curSum += len;
                        curSumSq += lenSq;
                        curSum4 += len4;
                        if (lenSq > curMaxLenSq) {
                            curMaxLenSq = lenSq;
                            curMaxEdge = i;
                        }
                    }
                    curScore = (
                        curSum * invCm +
                        W_RMS * Math.sqrt(curSumSq * invCm) +
                        W_L4 * Math.sqrt(Math.sqrt(curSum4 * invCm)) +
                        W_MAX * Math.sqrt(curMaxLenSq)
                    );
                }

                // Apply delta to only edges touching branches u (dU) and v (dV).
                // Works for both adjacent swaps and equal-height non-adjacent swaps.
                function applyPairShift(u, dU, v, dV) {
                    cTop[u] += dU;
                    cTop[v] += dV;
                    stampSeq++;
                    if (stampSeq === 0x7fffffff) {
                        edgeStamp.fill(0);
                        stampSeq = 1;
                    }
                    let touchedMax = false;
                    let maxSq = curMaxLenSq;
                    let maxE = curMaxEdge;

                    for (let k = incStart[u], end = incStart[u + 1]; k < end; k++) {
                        const e = incEdge[k];
                        edgeStamp[e] = stampSeq;
                        const a = cA[e];
                        const b = cB[e];
                        let dy = curDy[e];
                        if (a === u) dy -= dU;
                        else if (a === v) dy -= dV;
                        if (b === u) dy += dU;
                        else if (b === v) dy += dV;
                        const lenSq = cDxSq[e] + dy * dy;
                        const len = Math.sqrt(lenSq);
                        const len4 = lenSq * lenSq;
                        curSum += len - curLen[e];
                        curSumSq += lenSq - curLenSq[e];
                        curSum4 += len4 - curLen4[e];
                        curDy[e] = dy;
                        curLen[e] = len;
                        curLenSq[e] = lenSq;
                        curLen4[e] = len4;
                        if (lenSq > maxSq) {
                            maxSq = lenSq;
                            maxE = e;
                        } else if (e === curMaxEdge) {
                            touchedMax = true;
                        }
                    }
                    for (let k = incStart[v], end = incStart[v + 1]; k < end; k++) {
                        const e = incEdge[k];
                        if (edgeStamp[e] === stampSeq) continue;
                        const a = cA[e];
                        const dy = curDy[e] + (a === v ? -dV : dV);
                        const lenSq = cDxSq[e] + dy * dy;
                        const len = Math.sqrt(lenSq);
                        const len4 = lenSq * lenSq;
                        curSum += len - curLen[e];
                        curSumSq += lenSq - curLenSq[e];
                        curSum4 += len4 - curLen4[e];
                        curDy[e] = dy;
                        curLen[e] = len;
                        curLenSq[e] = lenSq;
                        curLen4[e] = len4;
                        if (lenSq > maxSq) {
                            maxSq = lenSq;
                            maxE = e;
                        } else if (e === curMaxEdge) {
                            touchedMax = true;
                        }
                    }
                    if (touchedMax && maxE === curMaxEdge) {
                        maxSq = 0;
                        maxE = 0;
                        for (let i = 0; i < cm; i++) {
                            if (curLenSq[i] > maxSq) {
                                maxSq = curLenSq[i];
                                maxE = i;
                            }
                        }
                    }
                    curMaxLenSq = maxSq;
                    curMaxEdge = maxE;
                    const meanSq = curSumSq * invCm;
                    const mean4 = curSum4 * invCm;
                    return (
                        curSum * invCm +
                        W_RMS * Math.sqrt(meanSq > 0 ? meanSq : 0) +
                        W_L4 * Math.sqrt(Math.sqrt(mean4 > 0 ? mean4 : 0)) +
                        W_MAX * Math.sqrt(curMaxLenSq)
                    );
                }

                function swapAdjacent(leftPos) {
                    const u = arr[leftPos];
                    const v = arr[leftPos + 1];
                    arr[leftPos] = v;
                    arr[leftPos + 1] = u;
                    return applyPairShift(u, cHeight[v] + BRANCH_GAP, v, -(cHeight[u] + BRANCH_GAP));
                }

                syncState();
                let passes = 0;
                while (passes < 12) {
                    let improved = false;
                    passes++;
                    // 1. Insertion moves via incremental adjacent swaps (O(cn * cm) total per pass)
                    for (let i = 0; i < cn; i++) {
                        let bestPos = i;
                        let bestSc = curScore;
                        let pos = i;
                        while (pos > 0) {
                            pos--;
                            const sc = swapAdjacent(pos);
                            if (sc < bestSc - 1e-4) {
                                bestSc = sc;
                                bestPos = pos;
                            }
                        }
                        while (pos < cn - 1) {
                            const sc = swapAdjacent(pos);
                            pos++;
                            if (sc < bestSc - 1e-4) {
                                bestSc = sc;
                                bestPos = pos;
                            }
                        }
                        while (pos > bestPos) {
                            pos--;
                            swapAdjacent(pos);
                        }
                        if (bestPos !== i) {
                            curScore = bestSc;
                            improved = true;
                        }
                    }
                    syncState();

                    // 2. Pairwise swaps (O(deg) fast path when heights match and state is clean)
                    let stateDirty = false;
                    for (let i = 0; i < cn; i++) {
                        for (let j = i + 1; j < cn; j++) {
                            const u = arr[i];
                            const v = arr[j];
                            if (cHeight[u] === cHeight[v]) {
                                if (stateDirty) {
                                    syncState();
                                    stateDirty = false;
                                }
                                const delta = cTop[v] - cTop[u];
                                arr[i] = v;
                                arr[j] = u;
                                const sc = applyPairShift(u, delta, v, -delta);
                                if (sc < curScore - 1e-4) {
                                    curScore = sc;
                                    improved = true;
                                } else {
                                    arr[i] = u;
                                    arr[j] = v;
                                    applyPairShift(u, -delta, v, delta);
                                }
                            } else {
                                arr[i] = v;
                                arr[j] = u;
                                const sc = evalComp(arr);
                                if (sc < curScore - 1e-4) {
                                    curScore = sc;
                                    improved = true;
                                    stateDirty = true;
                                } else {
                                    arr[i] = u;
                                    arr[j] = v;
                                }
                            }
                        }
                    }
                    if (improved) {
                        syncState();
                        continue;
                    }

                    // 3. 2-opt segment reversals (only after insertion + swap settle)
                    for (let i = 0; i < cn - 1; i++) {
                        for (let j = i + 2; j < cn; j++) {
                            let l = i, r = j;
                            while (l < r) {
                                const t = arr[l];
                                arr[l] = arr[r];
                                arr[r] = t;
                                l++;
                                r--;
                            }
                            const sc = evalComp(arr);
                            if (sc < curScore - 1e-4) {
                                curScore = sc;
                                improved = true;
                            } else {
                                l = i;
                                r = j;
                                while (l < r) {
                                    const t = arr[l];
                                    arr[l] = arr[r];
                                    arr[r] = t;
                                    l++;
                                    r--;
                                }
                            }
                        }
                    }
                    if (!improved) break;
                    syncState();
                }
                return { order: arr, score: evalComp(arr) };
            }

            const compIdentity = new Int32Array(cn);
            for (let i = 0; i < cn; i++) compIdentity[i] = i;

            let best = localSearch(compIdentity);

            // Barycenter heuristic seed (4 passes)
            const bary = new Int32Array(compIdentity);
            const posOf = new Int32Array(cn);
            const sums = new Float64Array(cn);
            const cnts = new Int32Array(cn);
            for (let iter = 0; iter < 4; iter++) {
                for (let p = 0; p < cn; p++) posOf[bary[p]] = p;
                sums.fill(0);
                cnts.fill(0);
                for (let i = 0; i < cm; i++) {
                    const a = cA[i];
                    const b = cB[i];
                    sums[a] += posOf[b]; cnts[a]++;
                    sums[b] += posOf[a]; cnts[b]++;
                }
                bary.sort((x, y) => {
                    const bx = cnts[x] ? sums[x] / cnts[x] : posOf[x];
                    const by = cnts[y] ? sums[y] / cnts[y] : posOf[y];
                    return bx - by || x - y;
                });
            }
            const baryRes = localSearch(bary);
            if (baryRes.score < best.score - 1e-4) best = baryRes;

            // Adaptive seeded restarts: stop early once search plateaus to save CPU/power
            const MIN_TRIALS = 12;
            const MAX_TRIALS = cn > 24 ? 24 : 32;
            const STAGNATION_LIMIT = cn > 24 ? 8 : 10;
            const seedArr = new Int32Array(cn);
            let stagnant = 0;
            for (let t = 0; t < MAX_TRIALS; t++) {
                seedArr.set(compIdentity);
                for (let i = cn - 1; i > 0; i--) {
                    const j = Math.floor(rng() * (i + 1));
                    const tmp = seedArr[i];
                    seedArr[i] = seedArr[j];
                    seedArr[j] = tmp;
                }
                const res = localSearch(seedArr);
                if (res.score < best.score - 1e-4) {
                    best = res;
                    stagnant = 0;
                } else {
                    stagnant++;
                    if (t + 1 >= MIN_TRIALS && stagnant >= STAGNATION_LIMIT) break;
                }
            }
            return Array.from(best.order, li => nodes[li]);
        }

        const finalOrder = new Int32Array(n);
        let writePos = 0;
        compMap.forEach(comp => {
            const opt = optimizeComponent(comp.nodes, comp.edges);
            for (let i = 0; i < opt.length; i++) finalOrder[writePos++] = opt[i];
        });
        for (let i = 0; i < isolated.length; i++) finalOrder[writePos++] = isolated[i];

        const after = evaluateGlobal(finalOrder);
        const changed = Array.prototype.some.call(finalOrder, (bIdx, pos) => bIdx !== pos);
        const improved = changed && after.score < before.score - 0.5;
        return {
            orderedRootIds: Array.from(finalOrder, bIdx => rootIds[bIdx]),
            changed: improved,
            before,
            after,
            edgeCount: m
        };
    }

    // ------------------------------------------------------------------------
    // Build a Compact Sub-Database for Highlighted Tree / Path PDF Export
    // Includes ONLY selected nodes & edges so layout has zero unnecessary gaps.
    // ------------------------------------------------------------------------
    function buildFilteredSubDb(db, vnodeSet, edgeSet) {
        const peopleMap = db.people || {};
        const marriagesMap = db.marriages || {};
        const selectedPeople = new Set();

        vnodeSet.forEach(vId => {
            if (vId.startsWith('person:')) {
                const pid = vId.slice(7);
                if (peopleMap[pid]) selectedPeople.add(pid);
            } else if (vId.startsWith('daughter-ph:')) {
                const pid = vId.slice(12);
                if (peopleMap[pid]) selectedPeople.add(pid);
            } else if (vId.startsWith('wife-ph:')) {
                const mid = vId.slice(8);
                const m = marriagesMap[mid];
                if (m && peopleMap[m.wifeId]) selectedPeople.add(m.wifeId);
            }
        });

        const subPeople = {};
        selectedPeople.forEach(pid => {
            subPeople[pid] = { ...peopleMap[pid] };
        });

        const subMarriages = {};
        Object.values(marriagesMap).forEach(m => {
            if (!selectedPeople.has(m.husbandId) || !selectedPeople.has(m.wifeId)) return;
            const keptChildren = (m.children || []).filter(
                cid => selectedPeople.has(cid) && edgeSet.has(`ch:${m.id}:${cid}`)
            );
            const hasSpouseEdge = edgeSet.has(`sp:${m.id}`);
            if (!hasSpouseEdge && keptChildren.length === 0) return;
            subMarriages[m.id] = {
                ...m,
                children: keptChildren
            };
        });

        const subHOrder = {};
        Object.entries(db.husbandWifeOrder || {}).forEach(([hid, list]) => {
            if (!subPeople[hid]) return;
            const filtered = (list || []).filter(mid => !!subMarriages[mid]);
            if (filtered.length) subHOrder[hid] = filtered;
        });

        const subWOrder = {};
        Object.entries(db.wifeMarriageOrder || {}).forEach(([wid, list]) => {
            if (!subPeople[wid]) return;
            const filtered = (list || []).filter(mid => !!subMarriages[mid]);
            if (filtered.length) subWOrder[wid] = filtered;
        });

        const subDaughterStatus = {};
        Object.entries(db.daughterStatus || {}).forEach(([pid, status]) => {
            if (subPeople[pid]) subDaughterStatus[pid] = status;
        });

        // Keep original branch order for any roots still present in subDb
        const parented = new Set();
        const wives = new Set();
        Object.values(subMarriages).forEach(m => {
            wives.add(m.wifeId);
            m.children.forEach(cid => parented.add(cid));
        });

        const subBranches = [];
        const addedRoots = new Set();
        (db.branches || []).forEach(br => {
            if (subPeople[br.rootId] && !parented.has(br.rootId) && !wives.has(br.rootId) && !addedRoots.has(br.rootId)) {
                subBranches.push({ ...br, pinnedGen: null });
                addedRoots.add(br.rootId);
            }
        });
        Object.keys(subPeople).forEach(pid => {
            const p = subPeople[pid];
            if (!parented.has(pid) && !(p.gender === 'F' && wives.has(pid)) && !addedRoots.has(pid)) {
                subBranches.push({
                    id: `b_${pid}`,
                    rootId: pid,
                    label: primaryName(p).split(/\s+/).slice(-1)[0] || 'Branch',
                    pinnedGen: null
                });
                addedRoots.add(pid);
            }
        });

        return {
            version: 2,
            imageDir: db.imageDir,
            useImages: db.useImages,
            branches: subBranches,
            people: subPeople,
            marriages: subMarriages,
            husbandWifeOrder: subHOrder,
            wifeMarriageOrder: subWOrder,
            daughterStatus: subDaughterStatus
        };
    }

    function getAnonymousSpouseLabel(graph, node) {
        if (!graph || !node || !node.person || !node.person.isAnon) return '';
        const p = node.person;
        if (p.gender === 'F') {
            if (typeof node.wifeIndex === 'number' && node.wifeIndex >= 0) {
                if ((node.wifeCount || 0) < 2) return '';
                return `Wife #${node.wifeIndex + 1}`;
            }
            const wMids = graph.wifeMarriages.get(p.id) || [];
            const mid = node.marriageId || (wMids.length ? wMids[wMids.length - 1] : null);
            const m = mid ? graph.marriages.get(mid) : null;
            if (!m) return '';
            const hList = graph.husbandMarriages.get(m.husbandId) || [];
            if (hList.length < 2) return '';
            const idx = hList.indexOf(mid);
            return idx >= 0 ? `Wife #${idx + 1}` : '';
        }
        if (p.gender === 'M') {
            const hMids = graph.husbandMarriages.get(p.id) || [];
            if (!hMids.length) return '';
            const m = graph.marriages.get(hMids[0]);
            if (!m) return '';
            const wList = graph.wifeMarriages.get(m.wifeId) || [];
            if (wList.length < 2) return '';
            const idx = wList.indexOf(m.id);
            return idx >= 0 ? `Husband #${idx + 1}` : '';
        }
        return '';
    }

    function formatPersonSummary(person, sel) {
        if (!person || !sel) return '';
        const a = sel.ancestorCount || 0;
        const d = sel.descendantCount || 0;
        const sp = sel.spouseCount || 0;
        const s = sel.siblingCount || 0;

        const parts = [
            a === 0 ? 'branch head' : `${a} ${a === 1 ? 'ancestor' : 'ancestors'}`,
            `${d} ${d === 1 ? 'descendant' : 'descendants'}`,
            `${sp} ${sp === 1 ? 'spouse' : 'spouses'}`,
            `${s} ${s === 1 ? 'sibling' : 'siblings'}`
        ];

        const years = formatYears(person);
        if (years) parts.push(years);

        return parts.join(' · ');
    }

    return {
        RELATION_COLORS,
        escapeHtml,
        isAnonymous,
        primaryName,
        displayName,
        formatYears,
        toInitials,
        genderBgColor,
        genderClass,
        applyAvatar,
        clearImageCache,
        buildGraph,
        computeBalancedBranchOrder,
        buildFilteredSubDb,
        getAnonymousSpouseLabel,
        formatPersonSummary
    };
})();
