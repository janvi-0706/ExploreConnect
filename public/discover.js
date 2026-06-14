document.addEventListener('DOMContentLoaded', () => {
    const discoverForm = document.getElementById('discoverForm');
    const discoverSearchBtn = document.getElementById('discoverSearchBtn');

    // Auto-fill from URL params (from dashboard quick-start)
    const urlParams = new URLSearchParams(window.location.search);
    const urlProduct = urlParams.get('product');
    const urlCity = urlParams.get('city');
    if (urlProduct) document.getElementById('discoverProduct').value = urlProduct;
    if (urlCity) document.getElementById('discoverCity').value = urlCity;
    // Auto-trigger search if both params present
    const autoSearch = urlProduct && urlCity;
    const discoverLoading = document.getElementById('discoverLoading');
    const discoverResultsSection = document.getElementById('discoverResultsSection');
    const discoverResultsBody = document.getElementById('discoverResultsBody');
    const discoverResultsCount = document.getElementById('discoverResultsCount');
    const discoverEmpty = document.getElementById('discoverEmpty');
    const selectAllCheckbox = document.getElementById('selectAllCheckbox');
    const selectAllBtn = document.getElementById('selectAllBtn');
    const exportCsvBtn = document.getElementById('exportCsvBtn');
    const sendEmailsBtn = document.getElementById('sendEmailsBtn');

    // Email compose section
    const emailComposeSection = document.getElementById('emailComposeSection');
    const emailRecipientCount = document.getElementById('emailRecipientCount');
    const composeEmailForm = document.getElementById('composeEmailForm');
    const emailSubject = document.getElementById('emailSubject');
    const emailBody = document.getElementById('emailBody');
    const composeFileInput = document.getElementById('composeFileInput');
    const composeFileDropArea = document.getElementById('composeFileDropArea');
    const composeSelectedFile = document.getElementById('composeSelectedFile');
    const composeFileNameText = document.getElementById('composeFileNameText');
    const composeRemoveFileBtn = document.getElementById('composeRemoveFileBtn');
    const sendNowBtn = document.getElementById('sendNowBtn');

    let discoverResults = [];
    let lastSearchedProduct = '';
    let lastSearchedCity = '';

    function showToast(message, type = 'success') {
        Toastify({
            text: message,
            duration: 4000,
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

    function renderResults(results) {
        discoverResults = results;
        discoverResultsBody.innerHTML = '';

        if (results.length === 0) {
            discoverResultsSection.classList.add('hidden');
            discoverEmpty.classList.remove('hidden');
            emailComposeSection.classList.add('hidden');
            return;
        }

        discoverEmpty.classList.add('hidden');
        discoverResultsSection.classList.remove('hidden');

        const withEmail = results.filter(b => b.hasEmail || b.email).length;
        const needsEmail = results.length - withEmail;
        discoverResultsCount.textContent = `${results.length} contact${results.length === 1 ? '' : 's'} found · ${withEmail} with email · ${needsEmail} need email`;

        results.forEach((buyer, index) => {
            const tr = document.createElement('tr');
            tr.classList.add('fade-in');
            if (!buyer.email) tr.classList.add('needs-email-row');
            tr.style.animationDelay = `${index * 0.03}s`;

            const emailCell = buyer.email
                ? `<a href="mailto:${escapeHTML(buyer.email)}">${escapeHTML(buyer.email)}</a>`
                : `<input type="email" class="form-control discover-email-input" data-index="${index}" placeholder="Add email..." value="">`;

            const hasEmail = buyer.email ? true : false;
            
            const websiteHref = (buyer.website && /^https?:\/\//i.test(buyer.website))
                ? buyer.website
                : `https://${buyer.website}`;

            tr.innerHTML = `
                <td><input type="checkbox" class="result-checkbox" data-index="${index}" ${hasEmail ? 'checked' : ''}></td>
                <td><strong>${escapeHTML(buyer.companyName)}</strong></td>
                <td>${escapeHTML(buyer.contactPerson || '-')}</td>
                <td><span class="badge">${escapeHTML(buyer.designation || 'Buyer')}</span></td>
                <td class="email-cell">${emailCell}</td>
                <td>${buyer.website ? `<a href="${escapeHTML(websiteHref)}" target="_blank" rel="noopener">${escapeHTML(buyer.website)}</a>` : '-'}</td>
                <td><span class="badge">${escapeHTML(buyer.sourcePlatform || '-')}</span></td>
            `;
            discoverResultsBody.appendChild(tr);
        });

        document.querySelectorAll('.discover-email-input').forEach((input) => {
            input.addEventListener('input', syncEmailInputs);
        });

        selectAllCheckbox.checked = true;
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

    function getSelectedBuyersWithEmail() {
        syncEmailInputs();
        const checkboxes = document.querySelectorAll('.result-checkbox:checked');
        return [...checkboxes]
            .map(cb => ({ ...discoverResults[parseInt(cb.dataset.index, 10)] }))
            .filter(b => b.email);
    }

    // Search form submit
    discoverForm.addEventListener('submit', async (e) => {
        e.preventDefault();

        const product = document.getElementById('discoverProduct').value.trim();
        const city = document.getElementById('discoverCity').value.trim();
        lastSearchedProduct = product;
        lastSearchedCity = city;

        setSearching(true);
        discoverResultsSection.classList.add('hidden');
        discoverEmpty.classList.add('hidden');
        emailComposeSection.classList.add('hidden');

        try {
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), 180000);

            const response = await fetch('/api/discover/search', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'same-origin',
                body: JSON.stringify({ product, city, platforms: [] }),
                signal: controller.signal
            });
            clearTimeout(timeoutId);

            let data;
            const contentType = response.headers.get('content-type') || '';
            if (contentType.includes('application/json')) {
                data = await response.json();
            } else {
                throw new Error(`Server error (${response.status}). Restart and try again.`);
            }

            if (response.ok && data.success) {
                renderResults(data.results || []);
                showToast(data.message || `Found ${data.count} contacts`);

                // Auto-set email subject
                if (emailSubject) {
                    emailSubject.value = `${product} - Business Inquiry`;
                }
            } else {
                showToast(data.error || 'Search failed', 'error');
                discoverEmpty.classList.remove('hidden');
            }
        } catch (err) {
            if (err.name === 'AbortError') {
                showToast('Search timed out. Try a more specific product or city.', 'error');
            } else {
                showToast(err.message || 'Search failed.', 'error');
            }
            discoverEmpty.classList.remove('hidden');
        } finally {
            setSearching(false);
        }
    });

    // Select all
    selectAllCheckbox.addEventListener('change', () => {
        document.querySelectorAll('.result-checkbox').forEach(cb => {
            cb.checked = selectAllCheckbox.checked;
        });
    });

    selectAllBtn.addEventListener('click', () => {
        selectAllCheckbox.checked = true;
        document.querySelectorAll('.result-checkbox').forEach(cb => cb.checked = true);
    });

    // Export CSV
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
                showToast('Export failed', 'error');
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

    // Send Emails button → show compose section
    sendEmailsBtn.addEventListener('click', () => {
        const selected = getSelectedBuyersWithEmail();
        if (selected.length === 0) {
            showToast('No contacts with email selected. Add emails or select contacts with emails.', 'error');
            return;
        }
        emailRecipientCount.textContent = `Sending to ${selected.length} contact${selected.length === 1 ? '' : 's'} with email`;
        emailComposeSection.classList.remove('hidden');
        emailComposeSection.scrollIntoView({ behavior: 'smooth' });
    });

    // File handling for compose
    function handleComposeFileSelect() {
        const file = composeFileInput.files[0];
        if (file) {
            composeFileNameText.textContent = file.name;
            composeSelectedFile.classList.remove('hidden');
            composeFileDropArea.style.display = 'none';
        }
    }

    function resetComposeFile() {
        composeFileInput.value = '';
        composeSelectedFile.classList.add('hidden');
        composeFileDropArea.style.display = 'block';
    }

    composeFileInput.addEventListener('change', handleComposeFileSelect);
    composeRemoveFileBtn.addEventListener('click', resetComposeFile);

    ['dragenter', 'dragover', 'dragleave', 'drop'].forEach(ev => {
        composeFileDropArea.addEventListener(ev, (e) => { e.preventDefault(); e.stopPropagation(); });
    });
    ['dragenter', 'dragover'].forEach(ev => {
        composeFileDropArea.addEventListener(ev, () => composeFileDropArea.classList.add('dragover'));
    });
    ['dragleave', 'drop'].forEach(ev => {
        composeFileDropArea.addEventListener(ev, () => composeFileDropArea.classList.remove('dragover'));
    });
    composeFileDropArea.addEventListener('drop', (e) => {
        if (e.dataTransfer.files.length) {
            composeFileInput.files = e.dataTransfer.files;
            handleComposeFileSelect();
        }
    });

    // Compose form submit — send emails to selected discovered contacts
    composeEmailForm.addEventListener('submit', async (e) => {
        e.preventDefault();

        const selected = getSelectedBuyersWithEmail();
        if (selected.length === 0) {
            showToast('No contacts with email selected', 'error');
            return;
        }

        const file = composeFileInput.files[0];
        if (!file) {
            showToast('Please upload a file to attach', 'error');
            return;
        }

        const subject = emailSubject.value.trim();
        const body = emailBody.value;

        // First import contacts to directory, then send emails
        sendNowBtn.disabled = true;
        sendNowBtn.classList.add('loading');

        try {
            // Import to directory first
            const importRes = await fetch('/api/discover/import', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ buyers: selected })
            });
            const importData = await importRes.json();
            if (importData.added > 0) {
                showToast(`Added ${importData.added} contacts to directory`);
            }

            // Now send emails via send-all with uploaded file
            const formData = new FormData();
            formData.append('file', file);
            formData.append('subject', subject);
            formData.append('body', body);
            formData.append('product', lastSearchedProduct);

            const sendRes = await fetch('/api/send-all', {
                method: 'POST',
                body: formData
            });
            const sendData = await sendRes.json();

            if (sendRes.ok && sendData.success) {
                showToast(`✅ Sent ${sendData.totalSent} emails successfully! Failed: ${sendData.totalFailed}`);
                emailComposeSection.classList.add('hidden');
            } else {
                showToast(sendData.error || 'Failed to send emails', 'error');
            }
        } catch (err) {
            showToast('Network error sending emails', 'error');
        } finally {
            sendNowBtn.disabled = false;
            sendNowBtn.classList.remove('loading');
        }
    });

    // Auto-trigger search if coming from dashboard with params
    if (autoSearch) {
        setTimeout(() => discoverForm.dispatchEvent(new Event('submit')), 300);
    }
});
