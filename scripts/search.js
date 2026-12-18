/* ============================================================================
 * FamilyTree Search Widget
 * Reusable ranked search dropdown with keyboard navigation (/, Ctrl+Shift+F,
 * Escape, ArrowUp, ArrowDown, Enter).
 * ============================================================================ */

window.FamilySearch = (function() {
    'use strict';

    function create(opts) {
        const {
            input,
            clearBtn,
            dropdown,
            graph,
            onSelect,
            limit = 12,
            enableGlobalHotkey = false,
            selectOnBlur = false
        } = opts;

        let activeIndex = -1;
        let currentResults = [];

        function setActive(index) {
            const buttons = dropdown.querySelectorAll('.search-option');
            if (!buttons.length) {
                activeIndex = -1;
                return;
            }
            activeIndex = (index + buttons.length) % buttons.length;
            buttons.forEach((btn, i) => {
                btn.classList.toggle('is-active', i === activeIndex);
            });
            buttons[activeIndex].scrollIntoView({ block: 'nearest' });
        }

        function close() {
            dropdown.innerHTML = '';
            currentResults = [];
            activeIndex = -1;
        }

        function render(query) {
            const trimmed = query.trim();
            if (trimmed.length < 1) {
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
                window.FamilyGraph.applyAvatar(av, person);

                const text = document.createElement('span');
                text.className = 'search-option-text';

                const name = document.createElement('span');
                name.className = 'search-option-name';
                name.textContent = window.FamilyGraph.displayName(person);
                text.appendChild(name);

                if (person.nickname) {
                    const nick = document.createElement('span');
                    nick.className = 'search-option-nick';
                    nick.textContent = person.nickname;
                    text.appendChild(nick);
                }

                btn.appendChild(av);
                btn.appendChild(text);

                if (person.late) {
                    const badge = document.createElement('span');
                    badge.className = 'search-option-badge';
                    badge.textContent = 'Late';
                    btn.appendChild(badge);
                }

                btn.addEventListener('mousedown', (e) => {
                    // Prevent input blur before click registers
                    e.preventDefault();
                });

                btn.addEventListener('click', () => {
                    choose(person);
                });

                btn.addEventListener('mouseenter', () => {
                    setActive(idx);
                });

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
            if (!selectOnBlur) {
                setTimeout(() => close(), 120);
            }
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
                    if (input.offsetParent === null) return; // hidden view
                    e.preventDefault();
                    input.focus();
                    input.select();
                }
            });
        }

        return { close, focus: () => input.focus(), clear: () => { input.value = ''; close(); } };
    }

    return { create };
})();
