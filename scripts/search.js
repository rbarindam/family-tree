/* ============================================================================
 * FamilyTree v2 Search Widget
 * Reusable ranked search dropdown with keyboard navigation (/, Ctrl+Shift+F,
 * Escape, ArrowUp, ArrowDown, Enter), ৺ deceased prefix, gray nicknames,
 * and dynamic graph swapping after edits.
 * ============================================================================ */

window.FamilySearch = (function() {
    'use strict';

    function create(opts) {
        const {
            input,
            clearBtn,
            dropdown,
            limit = 12,
            enableGlobalHotkey = false,
            selectOnBlur = false,
            onSelect
        } = opts;

        let graph = opts.graph;
        let activeIndex = -1;
        let currentResults = [];

        function setGraph(nextGraph) {
            graph = nextGraph;
            if (input.value.trim().length >= 1 && dropdown.children.length > 0) {
                render(input.value);
            }
        }

        function setActive(index) {
            const buttons = dropdown.querySelectorAll('.search-option');
            if (!buttons.length) {
                activeIndex = -1;
                return;
            }
            activeIndex = (index + buttons.length) % buttons.length;
            buttons.forEach((btn, i) => btn.classList.toggle('is-active', i === activeIndex));
            buttons[activeIndex].scrollIntoView({ block: 'nearest' });
        }

        function close() {
            dropdown.innerHTML = '';
            currentResults = [];
            activeIndex = -1;
        }

        function getContextLabel(person) {
            if (!graph || !person) return '';
            const pmId = graph.parentMarriageOf && graph.parentMarriageOf.get(person.id);
            if (pmId) {
                const pm = graph.marriages && graph.marriages.get(pmId);
                if (pm) {
                    const father = pm.husbandId ? graph.byPersonId.get(pm.husbandId) : null;
                    const mother = pm.wifeId ? graph.byPersonId.get(pm.wifeId) : null;
                    const fatherName = father && !window.FamilyGraph.isAnonymous(father)
                        ? window.FamilyGraph.displayName(father, true)
                        : '';
                    const motherName = mother && !window.FamilyGraph.isAnonymous(mother)
                        ? window.FamilyGraph.displayName(mother, true)
                        : '';
                    const parentName = fatherName || motherName;
                    if (parentName) {
                        const rel = person.gender === 'M'
                            ? 'son'
                            : (person.gender === 'F' ? 'daughter' : 'child');
                        return `(${rel} of ${parentName})`;
                    }
                }
            }

            let cur = person.id;
            const seen = new Set();
            const markers = Array.isArray(graph.branchMarkers) ? graph.branchMarkers : [];
            while (cur && !seen.has(cur)) {
                seen.add(cur);
                const bm = markers.find(b => b.rootId === cur);
                if (bm && bm.label) return `(${bm.label})`;
                const curPmId = graph.parentMarriageOf && graph.parentMarriageOf.get(cur);
                if (curPmId) {
                    const m = graph.marriages && graph.marriages.get(curPmId);
                    cur = m ? m.husbandId : null;
                    continue;
                }
                const cp = graph.byPersonId && graph.byPersonId.get(cur);
                if (cp && cp.gender === 'F') {
                    const wms = graph.wifeMarriages && graph.wifeMarriages.get(cur);
                    if (wms && wms.length) {
                        const m = graph.marriages && graph.marriages.get(wms[wms.length - 1]);
                        cur = m ? m.husbandId : null;
                        continue;
                    }
                }
                break;
            }
            return '';
        }

        function render(query) {
            const trimmed = query.trim();
            if (trimmed.length < 1 || !graph) {
                close();
                return;
            }

            const { results, total } = graph.searchPeople(trimmed, limit);
            currentResults = results;
            dropdown.innerHTML = '';
            activeIndex = -1;

            if (!results.length) {
                const empty = document.createElement('div');
                empty.className = 'search-empty';
                empty.textContent = `No match for "${trimmed}"`;
                dropdown.appendChild(empty);
                return;
            }

            results.forEach((person, idx) => {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'search-option';
                btn.dataset.id = person.id;

                const av = document.createElement('span');
                av.className = 'search-option-avatar avatar-box';
                window.FamilyGraph.applyAvatar(av, person, person.image);

                const text = document.createElement('span');
                text.className = 'search-option-text';

                const hasReal = !!String(person.name || '').trim();
                const name = document.createElement('span');
                name.className = 'search-option-name';
                const nameText = document.createElement('span');
                if (!hasReal) nameText.style.color = 'var(--card-nick)';
                nameText.textContent = window.FamilyGraph.displayName(person, true);
                name.appendChild(nameText);

                const ctxLabel = getContextLabel(person);
                if (ctxLabel) {
                    const ctx = document.createElement('span');
                    ctx.className = 'search-option-context';
                    ctx.textContent = ctxLabel;
                    name.appendChild(ctx);
                }
                text.appendChild(name);

                if (hasReal && person.nickname) {
                    const nick = document.createElement('span');
                    nick.className = 'search-option-nick';
                    nick.textContent = person.nickname;
                    text.appendChild(nick);
                }

                btn.appendChild(av);
                btn.appendChild(text);

                const years = window.FamilyGraph.formatYears(person);
                if (years) {
                    const badge = document.createElement('span');
                    badge.className = 'search-option-badge';
                    badge.textContent = years;
                    btn.appendChild(badge);
                }

                btn.addEventListener('mousedown', (e) => e.preventDefault());
                btn.addEventListener('click', () => choose(person));
                btn.addEventListener('mouseenter', () => setActive(idx));
                dropdown.appendChild(btn);
            });

            if (total > results.length) {
                const meta = document.createElement('div');
                meta.className = 'search-meta';
                meta.textContent = `Showing ${results.length} of ${total} matches — keep typing to narrow`;
                dropdown.appendChild(meta);
            }

            setActive(0);
        }

        function choose(person) {
            if (!person) return;
            input.value = '';
            close();
            input.blur();
            if (onSelect) onSelect(person);
        }

        input.addEventListener('input', () => render(input.value));
        input.addEventListener('focus', () => {
            if (input.value.trim().length >= 1) render(input.value);
        });
        input.addEventListener('blur', () => {
            if (!selectOnBlur) setTimeout(() => close(), 120);
        });

        input.addEventListener('keydown', (e) => {
            if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActive(activeIndex + 1);
            } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActive(activeIndex - 1);
            } else if (e.key === 'Enter') {
                if (currentResults.length) {
                    e.preventDefault();
                    choose(currentResults[Math.max(0, activeIndex)]);
                }
            } else if (e.key === 'Escape') {
                e.stopPropagation();
                input.value = '';
                close();
                input.blur();
            }
        });

        if (clearBtn) {
            clearBtn.addEventListener('click', () => {
                input.value = '';
                close();
                input.focus();
            });
        }

        if (enableGlobalHotkey) {
            window.addEventListener('keydown', (e) => {
                const tag = (document.activeElement && document.activeElement.tagName) || '';
                const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
                if ((e.ctrlKey && e.shiftKey && (e.key === 'F' || e.key === 'f')) || (!typing && e.key === '/')) {
                    if (input.offsetParent === null) return;
                    e.preventDefault();
                    input.focus();
                    input.select();
                }
            });
        }

        return { setGraph, close, focus: () => input.focus(), clear: () => { input.value = ''; close(); } };
    }

    return { create };
})();
