document.addEventListener('DOMContentLoaded', () => {
    const discoverForm = document.getElementById('discoverForm');
    const discoverSearchBtn = document.getElementById('discoverSearchBtn');
    const discoverLoading = document.getElementById('discoverLoading');
    const discoverResultsSection = document.getElementById('discoverResultsSection');
    const discoverResultsBody = document.getElementById('discoverResultsBody');
    const discoverResultsCount = document.getElementById('discoverResultsCount');
    const discoverEmpty = document.getElementById('discoverEmpty');
    const selectAllCheckbox = document.getElementById('selectAllCheckbox');
    const selectAllBtn = document.getElementById('selectAllBtn');
    const exportCsvBtn = document.getElementById('exportCsvBtn');
    const importSelectedBtn = document.getElementById('importSelectedBtn');
    const importAllBtn = document.getElementById('importAllBtn');
    const sendEmailsBtn = document.getElementById('sendEmailsBtn');

    let discoverResults = [];
    let lastSearchedProduct = '';

    function showToast(message, type = 'success') {
        Toastify({
            text: message,
            duration: 3500,
            gravity: 'bottom',
            position: 'right',
            style: {
                background: type === 'success'
                    ? 'linear-gradient(to right, #10b981, #059669)'
                    : 'linear-gradient(to right, #ef4444, #dc2626)',
                borderRadius: '8px',
                fontFamily: 'Inter, sans-serif',
                fontSize: '14px'
            }
        }).showToast();
    }

    function escapeHTML(str) {
        return str ? str.toString().replace(/[&<>'"]/g,
            tag => ({
                '&': '&amp;',
                '<': '&lt;',
                '>': '&gt;',
                "'": '&#39;',
                '"': '&quot;'
            }[tag] || tag)
        ) : '';
    }

    function setSearching(isSearching) {
        discoverSearchBtn.disabled = isSearching;
        discoverSearchBtn.classList.toggle('loading', isSearching);
        discoverLoading.classList.toggle('hidden', !isSearching);
    }

    function getSelectedPlatforms() {
        return [...document.querySelectorAll('input[name="platform"]:checked')].map(cb => cb.value);
    }

    function syncEmailInputs() {
        document.querySelectorAll('.discover-email-input').forEach((input) => {
            const index = parseInt(input.dataset.index, 10);
            if (!Number.isNaN(index) && discoverResults[index]) {
                discoverResults[index].email = input.value.trim();
                discoverResults[index].hasEmail = Boolean(input.value.trim());
                discoverResults[index].needsEmail = !input.value.trim();
            }
        });
    }

    function renderResults(results) {
        discoverResults = results;
        discoverResultsBody.innerHTML = '';

        if (results.length === 0) {
            discoverResultsSection.classList.add('hidden');
            discoverEmpty.classList.remove('hidden');
            return;
        }

        discoverEmpty.classList.add('hidden');
        discoverResultsSection.classList.remove('hidden');

        const inDirectory = results.filter(b => b.inDirectory).length;
        const withEmail = results.filter(b => b.hasEmail || b.email).length;
        const needsEmail = results.length - withEmail;
        const newFromWeb = results.length - inDirectory;
        discoverResultsCount.textContent = `${results.length} match${results.length === 1 ? '' : 'es'} · ${inDirectory} in directory · ${newFromWeb} from web · ${withEmail} with email`;

        results.forEach((buyer, index) => {
            const tr = document.createElement('tr');
            tr.classList.add('fade-in');
            if (buyer.needsEmail && !buyer.email) tr.classList.add('needs-email-row');
            tr.style.animationDelay = `${index * 0.03}s`;

            let statusBadge;
            if (buyer.inDirectory) {
                statusBadge = '<span class="badge badge-directory">In directory</span>';
            } else if (buyer.hasEmail || buyer.email) {
                statusBadge = '<span class="badge badge-success">New · Verified</span>';
            } else {
                statusBadge = '<span class="badge badge-warning">New · Needs email</span>';
            }

            const emailCell = buyer.email
                ? `<a href="mailto:${escapeHTML(buyer.email)}">${escapeHTML(buyer.email)}</a>`
                : `<input type="email" class="form-control discover-email-input" data-index="${index}" placeholder="Add email manually..." value="">`;

            tr.innerHTML = `
                <td><input type="checkbox" class="result-checkbox" data-index="${index}" checked></td>
                <td><strong>${escapeHTML(buyer.companyName)}</strong></td>
                <td>${escapeHTML(buyer.contactPerson || '-')}</td>
                <td><span class="badge">${escapeHTML(buyer.designation || 'Importer / Buyer')}</span></td>
                <td>${statusBadge}</td>
                <td class="email-cell">${emailCell}</td>
                <td>${buyer.website ? `<a href="https://${escapeHTML(buyer.website)}" target="_blank" rel="noopener">${escapeHTML(buyer.website)}</a>` : '-'}</td>
                <td>${escapeHTML(buyer.country || '-')}</td>
                <td>${escapeHTML(buyer.sourcePlatform || '-')}</td>
            `;
            discoverResultsBody.appendChild(tr);
        });

        document.querySelectorAll('.discover-email-input').forEach((input) => {
            input.addEventListener('input', syncEmailInputs);
        });

        selectAllCheckbox.checked = true;
    }

    function getSelectedBuyers() {
        syncEmailInputs();
        const checkboxes = document.querySelectorAll('.result-checkbox:checked');
        return [...checkboxes].map(cb => ({ ...discoverResults[parseInt(cb.dataset.index, 10)] }));
    }

    discoverForm.addEventListener('submit', async (e) => {
        e.preventDefault();

        const product = document.getElementById('discoverProduct').value.trim();
        lastSearchedProduct = product;
        const country = document.getElementById('discoverCountry').value.trim();
        const platforms = getSelectedPlatforms();

        if (!platforms.length) {
            showToast('Select at least one platform to search', 'error');
            return;
        }

        setSearching(true);
        discoverResultsSection.classList.add('hidden');
        discoverEmpty.classList.add('hidden');

        try {
            if (window.location.protocol === 'file:') {
                showToast('Open http://localhost:3000/discover.html in your browser (do not open the HTML file directly).', 'error');
                return;
            }

            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), 180000);

            const response = await fetch('/api/discover/search', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'same-origin',
                body: JSON.stringify({ product, country, platforms }),
                signal: controller.signal
            });
            clearTimeout(timeoutId);

            let data;
            const contentType = response.headers.get('content-type') || '';
            if (contentType.includes('application/json')) {
                data = await response.json();
            } else {
                throw new Error(
                    response.status === 404
                        ? 'Discover API not found. Stop the server (Ctrl+C) and run npm start again in the exportui folder.'
                        : `Server returned an unexpected response (${response.status}). Restart the server and try again.`
                );
            }

            if (response.ok && data.success) {
                renderResults(data.results || []);
                showToast(data.message || `Found ${data.count} buyers`);
            } else {
                showToast(data.error || 'Search failed', 'error');
                discoverEmpty.classList.remove('hidden');
            }
        } catch (err) {
            if (err.name === 'AbortError') {
                showToast('Search timed out. Try fewer platforms or a more specific product.', 'error');
            } else if (err.message?.includes('Failed to fetch') || err.message?.includes('NetworkError')) {
                showToast('Cannot reach the server. Use http://localhost:3000/discover.html and run npm start in the exportui folder.', 'error');
            } else {
                showToast(err.message || 'Search failed. Restart the server and try again.', 'error');
            }
            discoverEmpty.classList.remove('hidden');
        } finally {
            setSearching(false);
        }
    });

    selectAllCheckbox.addEventListener('change', () => {
        document.querySelectorAll('.result-checkbox').forEach(cb => {
            cb.checked = selectAllCheckbox.checked;
        });
    });

    selectAllBtn.addEventListener('click', () => {
        selectAllCheckbox.checked = true;
        document.querySelectorAll('.result-checkbox').forEach(cb => {
            cb.checked = true;
        });
    });

    exportCsvBtn.addEventListener('click', async () => {
        if (!discoverResults.length) {
            showToast('No results to export', 'error');
            return;
        }

        try {
            const response = await fetch('/api/discover/export', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ buyers: discoverResults })
            });

            if (!response.ok) {
                const data = await response.json();
                showToast(data.error || 'Export failed', 'error');
                return;
            }

            const blob = await response.blob();
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `discovered-buyers-${Date.now()}.csv`;
            a.click();
            URL.revokeObjectURL(url);
            showToast('CSV exported successfully');
        } catch {
            showToast('Export failed', 'error');
        }
    });

    async function importBuyers(buyers) {
        if (!buyers.length) {
            showToast('No buyers selected', 'error');
            return;
        }

        const toImport = buyers.filter(b => !b.inDirectory);
        if (toImport.length === 0) {
            showToast('Selected buyers are already in your directory', 'error');
            return;
        }

        const withoutEmail = toImport.filter(b => !b.email);
        if (withoutEmail.length > 0) {
            showToast(`${withoutEmail.length} new compan${withoutEmail.length === 1 ? 'y has' : 'ies have'} no email — add emails in the table or import anyway to save company details`, 'error');
        }

        importSelectedBtn.disabled = true;
        importAllBtn.disabled = true;

        try {
            const response = await fetch('/api/discover/import', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ buyers: toImport })
            });
            const data = await response.json();

            if (response.ok && data.success) {
                showToast(data.message);
            } else {
                showToast(data.error || 'Import failed', 'error');
            }
        } catch {
            showToast('Import failed', 'error');
        } finally {
            importSelectedBtn.disabled = false;
            importAllBtn.disabled = false;
        }
    }

    importSelectedBtn.addEventListener('click', () => {
        importBuyers(getSelectedBuyers());
    });

    importAllBtn.addEventListener('click', () => {
        syncEmailInputs();
        importBuyers([...discoverResults]);
    });

    sendEmailsBtn.addEventListener('click', async () => {
        if (!lastSearchedProduct) {
            showToast('Search for a product first', 'error');
            return;
        }

        syncEmailInputs();
        const withEmail = discoverResults.filter(b => b.email);
        const toImport = withEmail.filter(b => !b.inDirectory);

        if (!withEmail.length) {
            showToast('Add email addresses to at least one company before sending emails', 'error');
            return;
        }

        try {
            if (toImport.length > 0) {
            const response = await fetch('/api/discover/import', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ buyers: toImport })
            });
            const data = await response.json();
            if (response.ok && data.success && data.added > 0) {
                showToast(`Added ${data.added} buyers. Opening email page...`);
            }
            }
        } catch {
            // Continue to emails page
        }

        window.location.href = `emails.html?product=${encodeURIComponent(lastSearchedProduct)}`;
    });
});
