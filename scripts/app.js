/* ============================================================================
 * Family Tree — Static SPA Coordinator
 * Manages hash routing, theme persistence, view switching, global search,
 * and cross-view links (zero server, works directly via file://).
 * ============================================================================ */

(function() {
    'use strict';

    const THEME_KEY = 'family-tree-theme';

    function safeGetTheme() {
        try {
            return localStorage.getItem(THEME_KEY);
        } catch (_) {
            return null;
        }
    }

    function safeSetTheme(value) {
        try {
            localStorage.setItem(THEME_KEY, value);
        } catch (_) {
            /* ignore storage restrictions on file:// */
        }
    }

    function initTheme() {
        const saved = safeGetTheme();
        const mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: light)') : null;
        const theme = saved || (mq && mq.matches ? 'light' : 'dark');
        document.documentElement.setAttribute('data-theme', theme);
        if (mq && mq.addEventListener) {
            mq.addEventListener('change', (e) => {
                if (!safeGetTheme()) {
                    document.documentElement.setAttribute('data-theme', e.matches ? 'light' : 'dark');
                }
            });
        }
    }

    function toggleTheme() {
        const current = document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
        const next = current === 'light' ? 'dark' : 'light';
        document.documentElement.setAttribute('data-theme', next);
        safeSetTheme(next);
    }

    function setHashSilent(hash) {
        if (location.hash === hash) return;
        try {
            history.replaceState(null, '', hash);
        } catch (_) {
            location.hash = hash;
        }
    }

    function parseInitialRoute() {
        const rawHash = (location.hash || '').replace(/^#/, '');
        const params = new URLSearchParams(location.search);

        if (rawHash.startsWith('link')) {
            const parts = rawHash.split('/').filter(Boolean);
            return {
                mode: 'link',
                from: parts[1] ? decodeURIComponent(parts[1]) : params.get('from'),
                to: parts[2] ? decodeURIComponent(parts[2]) : params.get('to')
            };
        }

        if (rawHash.startsWith('path/')) {
            const parts = rawHash.split('/').filter(Boolean);
            return {
                mode: 'path',
                from: parts[1] ? decodeURIComponent(parts[1]) : null,
                to: parts[2] ? decodeURIComponent(parts[2]) : null
            };
        }

        if (rawHash.startsWith('focus=')) {
            return {
                mode: 'tree',
                focus: decodeURIComponent(rawHash.slice(6))
            };
        }

        if (params.get('from') || params.get('to')) {
            return {
                mode: 'link',
                from: params.get('from'),
                to: params.get('to')
            };
        }

        return {
            mode: 'tree',
            focus: params.get('focus') || null
        };
    }

    function renderSetupState() {
        const viewport = document.getElementById('tree-viewport');
        const topSearchWrap = document.getElementById('global-search-wrap');
        const randomBtn = document.getElementById('btn-random');
        const fitBtn = document.getElementById('btn-fit');
        const modeLinkBtn = document.getElementById('mode-link');
        const controls = document.querySelector('.tree-controls');
        const hint = document.querySelector('.tree-hint');
        if (topSearchWrap) topSearchWrap.classList.add('hidden');
        if (randomBtn) randomBtn.classList.add('hidden');
        if (fitBtn) fitBtn.classList.add('hidden');
        if (modeLinkBtn) modeLinkBtn.disabled = true;
        if (controls) controls.classList.add('hidden');
        if (hint) hint.classList.add('hidden');
        if (!viewport) return;
        viewport.innerHTML = `
            <div class="setup-shell">
                <div class="setup-card glass-pill">
                    <div class="setup-eyebrow">No Family Database Loaded</div>
                    <h1 class="setup-title">Connect your family data to get started</h1>
                    <p class="setup-copy">
                        This repository keeps code separate from personal data. Place your <code>data.js</code>
                        (and optional <code>images/</code>) in a local <code>db/</code> folder, or launch the mini
                        server pointing directly at your private folder.
                    </p>
                    <div class="setup-commands">
                        <div class="setup-cmd">
                            <span>Run with your private data folder</span>
                            <code>python3 server.py --db "/path/to/Family Tree" --open</code>
                        </div>
                        <div class="setup-cmd">
                            <span>Preview with the included sample dataset</span>
                            <code>python3 server.py --db docs/demo/db --open</code>
                        </div>
                    </div>
                </div>
            </div>
        `;
    }

    initTheme();

    window.addEventListener('DOMContentLoaded', () => {
        const themeBtn = document.getElementById('btn-theme');
        themeBtn.addEventListener('click', toggleTheme);

        const rawDb = typeof FAMILY_DB !== 'undefined' ? FAMILY_DB : null;
        if (!rawDb || !Array.isArray(rawDb.people) || rawDb.people.length === 0) {
            renderSetupState();
            return;
        }

        const graph = window.FamilyGraph.buildGraph(rawDb);

        const modeTreeBtn = document.getElementById('mode-tree');
        const modeLinkBtn = document.getElementById('mode-link');
        const topSearchWrap = document.getElementById('global-search-wrap');
        const randomBtn = document.getElementById('btn-random');
        const fitBtn = document.getElementById('btn-fit');
        const treeViewEl = document.getElementById('view-tree');
        const linkViewEl = document.getElementById('view-link');

        let currentMode = 'tree';

        function switchMode(mode) {
            currentMode = mode;
            const isTree = mode === 'tree';
            treeViewEl.classList.toggle('is-hidden', !isTree);
            linkViewEl.classList.toggle('is-hidden', isTree);
            modeTreeBtn.classList.toggle('is-active', isTree);
            modeLinkBtn.classList.toggle('is-active', !isTree);
            topSearchWrap.classList.toggle('hidden', !isTree);
            randomBtn.classList.toggle('hidden', !isTree);
            fitBtn.classList.toggle('hidden', !isTree);
            if (!isTree) {
                linkView.redrawIfVisible();
            }
        }

        const treeView = window.FamilyTreeView.create({
            graph,
            viewport: document.getElementById('tree-viewport'),
            world: document.getElementById('tree-world'),
            lanesEl: document.getElementById('gen-lanes'),
            edgesSvg: document.getElementById('tree-edges'),
            nodesEl: document.getElementById('tree-nodes'),
            previewEl: document.getElementById('hover-preview'),
            zoomPctEl: document.getElementById('zoom-pct'),
            dockEl: document.getElementById('selection-dock'),
            onOpenLink: (fromId, toId) => {
                switchMode('link');
                linkView.setEndpoints(fromId, toId, true);
            },
            onSelectionChange: (sel) => {
                if (currentMode !== 'tree') return;
                if (!sel) setHashSilent('#tree');
                else if (sel.mode === 'person') setHashSilent(`#focus=${encodeURIComponent(sel.personId)}`);
                else if (sel.mode === 'path') setHashSilent(`#path/${encodeURIComponent(sel.fromId)}/${encodeURIComponent(sel.toId)}`);
            }
        });

        const linkView = window.FamilyLinkView.create({
            graph,
            rootEl: linkViewEl,
            fromInput: document.getElementById('link-from-input'),
            fromClear: document.getElementById('link-from-clear'),
            fromDropdown: document.getElementById('link-from-dropdown'),
            fromChip: document.getElementById('link-from-chip'),
            toInput: document.getElementById('link-to-input'),
            toClear: document.getElementById('link-to-clear'),
            toDropdown: document.getElementById('link-to-dropdown'),
            toChip: document.getElementById('link-to-chip'),
            swapBtn: document.getElementById('btn-swap'),
            findBtn: document.getElementById('btn-find'),
            showOnTreeBtn: document.getElementById('btn-show-on-tree'),
            summaryEl: document.getElementById('link-summary'),
            stageEl: document.getElementById('link-stage'),
            svgEl: document.getElementById('link-svg'),
            rowsEl: document.getElementById('link-rows'),
            onJumpToPerson: (personId) => {
                switchMode('tree');
                treeView.selectPerson(personId, { frame: true, updateHash: true });
            },
            onShowPathOnTree: (fromId, toId) => {
                switchMode('tree');
                treeView.highlightPath(fromId, toId, true);
            },
            onRouteChange: (fromId, toId) => {
                if (currentMode === 'link') {
                    setHashSilent(`#link/${encodeURIComponent(fromId)}/${encodeURIComponent(toId)}`);
                }
            }
        });

        window.FamilySearch.create({
            input: document.getElementById('global-search-input'),
            clearBtn: document.getElementById('global-search-clear'),
            dropdown: document.getElementById('global-search-dropdown'),
            graph,
            enableGlobalHotkey: true,
            onSelect: (person) => {
                if (currentMode !== 'tree') switchMode('tree');
                treeView.selectPerson(person.id, { frame: true, updateHash: true });
            }
        });

        modeTreeBtn.addEventListener('click', () => {
            switchMode('tree');
            const sel = treeView.getActiveSelection();
            if (!sel) setHashSilent('#tree');
            else if (sel.mode === 'person') setHashSilent(`#focus=${encodeURIComponent(sel.personId)}`);
            else if (sel.mode === 'path') setHashSilent(`#path/${encodeURIComponent(sel.fromId)}/${encodeURIComponent(sel.toId)}`);
        });

        modeLinkBtn.addEventListener('click', () => {
            const active = treeView.getActiveSelection();
            switchMode('link');
            const existing = linkView.getEndpoints();
            if (active && active.mode === 'person') {
                linkView.setEndpoints(active.personId, existing.toId, true);
            } else if (active && active.mode === 'path') {
                linkView.setEndpoints(active.fromId, active.toId, true);
            } else {
                linkView.setEndpoints(existing.fromId, existing.toId, true);
            }
        });

        randomBtn.addEventListener('click', () => {
            const nextId = graph.getRandomPersonId();
            if (nextId) treeView.selectPerson(nextId, { frame: true, updateHash: true });
        });

        fitBtn.addEventListener('click', () => {
            treeView.fitAll(true);
        });

        document.getElementById('btn-zoom-in').addEventListener('click', () => treeView.zoomIn());
        document.getElementById('btn-zoom-out').addEventListener('click', () => treeView.zoomOut());
        document.getElementById('zoom-pct').addEventListener('click', () => treeView.fitAll(true));

        function applyCurrentRoute() {
            const route = parseInitialRoute();
            if (route.mode === 'link') {
                switchMode('link');
                linkView.setEndpoints(route.from, route.to, false);
            } else if (route.mode === 'path' && route.from && route.to) {
                switchMode('tree');
                treeView.highlightPath(route.from, route.to, false);
            } else {
                switchMode('tree');
                if (route.focus && graph.byPersonId.has(route.focus)) {
                    treeView.selectPerson(route.focus, { frame: true, updateHash: false });
                } else {
                    treeView.clearSelection(false);
                    treeView.fitAll(false);
                }
            }
        }

        window.addEventListener('hashchange', applyCurrentRoute);
        applyCurrentRoute();
    });
})();
