document.addEventListener('DOMContentLoaded', () => {
    // --- Elements ---
    const buyersTableBody = document.getElementById('buyersTableBody');
    const totalBuyersCount = document.getElementById('totalBuyersCount');
    const searchInput = document.getElementById('searchInput');
    const productFilter = document.getElementById('productFilter');
    const sendAllBtn = document.getElementById('sendAllBtn');
    const addBuyerBtn = document.getElementById('addBuyerBtn');
    
    // Upload Modal Elements
    const uploadModal = document.getElementById('uploadModal');
    const closeModalBtn = document.getElementById('closeModalBtn');
    const modalBuyerName = document.getElementById('modalBuyerName');
    const modalBuyerEmail = document.getElementById('modalBuyerEmail');
    const customFileForm = document.getElementById('customFileForm');
    const customFileInput = document.getElementById('customFileInput');
    const fileDropArea = document.getElementById('fileDropArea');
    const selectedFileName = document.getElementById('selectedFileName');
    const fileNameText = document.getElementById('fileNameText');
    const submitCustomFileBtn = document.getElementById('submitCustomFileBtn');

    // Add Buyer Modal Elements
    const addBuyerModal = document.getElementById('addBuyerModal');
    const closeAddBuyerModalBtn = document.getElementById('closeAddBuyerModalBtn');
    const addBuyerForm = document.getElementById('addBuyerForm');
    const submitAddBuyerBtn = document.getElementById('submitAddBuyerBtn');

    // Compose Email Modal Elements
    const composeModal = document.getElementById('composeModal');
    const closeComposeModalBtn = document.getElementById('closeComposeModalBtn');
    const composeEmailForm = document.getElementById('composeEmailForm');
    const composeTargetEmail = document.getElementById('composeTargetEmail');
    const composeTargetName = document.getElementById('composeTargetName');
    const composeMode = document.getElementById('composeMode');
    const composeProduct = document.getElementById('composeProduct');
    const composeSubject = document.getElementById('composeSubject');
    const composeBody = document.getElementById('composeBody');
    const composeRecipientLabel = document.getElementById('composeRecipientLabel');
    const submitComposeBtn = document.getElementById('submitComposeBtn');

    // --- State ---
    let buyersList = [];

    // --- Initialization ---
    fetchBuyers();

    // --- Toast Notifications ---
    function showToast(message, type = 'success') {
        Toastify({
            text: message,
            duration: 3000,
            gravity: "bottom",
            position: "right",
            style: {
                background: type === 'success' ? "linear-gradient(to right, #10b981, #059669)" : "linear-gradient(to right, #ef4444, #dc2626)",
                borderRadius: "8px",
                boxShadow: "0 4px 12px rgba(0,0,0,0.15)",
                fontFamily: "Inter, sans-serif",
                fontSize: "14px"
            }
        }).showToast();
    }

    // --- API Calls ---
    async function fetchBuyers() {
        try {
            const response = await fetch('/api/buyers');
            const data = await response.json();
            
            if (data.success) {
                buyersList = data.buyers;
                if (totalBuyersCount) totalBuyersCount.textContent = data.count;
                if (buyersTableBody) renderTable(buyersList);
                populateProductSuggestions();
                populateEmailDropdown();
                initEmailProductFromUrl();
                updateDashboardStats();
            } else {
                showToast("Failed to load buyers", "error");
                if (buyersTableBody) renderError("Failed to load buyers data.");
            }
        } catch (error) {
            console.error('Error fetching buyers:', error);
            showToast("Network error while loading buyers", "error");
            renderError("Network error. Is the server running?");
        }
    }

    function normalizeProductTerm(term) {
        return (term || '').trim().toLowerCase().replace(/\s+/g, ' ');
    }

    function productsMatch(stored, search) {
        const a = normalizeProductTerm(stored);
        const b = normalizeProductTerm(search);
        if (!a || !b) return false;
        if (a === b || a.includes(b) || b.includes(a)) return true;
        if (a.endsWith('s') && a.slice(0, -1) === b) return true;
        if (b.endsWith('s') && b.slice(0, -1) === a) return true;
        return false;
    }

    function parseProductListForFilter(value) {
        return (value || '').split(/[|,]/).map(p => p.trim().toLowerCase()).filter(Boolean);
    }

    function buyerMatchesProduct(buyer, product) {
        if (!product || !product.trim()) return false;
        const interested = (buyer.productsInterestedIn || '').trim();
        if (!interested) return false;
        const products = interested.split(/[|,]/).map(p => p.trim()).filter(Boolean);
        return products.some(p => productsMatch(p, product));
    }

    function getBuyersForProduct(product) {
        if (!product || !product.trim()) return [];
        return buyersList.filter(buyer => buyerMatchesProduct(buyer, product));
    }

    async function sendToAll() {
        const product = productFilter?.value?.trim();
        if (!product) {
            showToast('Enter a product in the filter to send emails only to matching buyers', 'error');
            return;
        }

        const matching = getBuyersForProduct(product);
        if (matching.length === 0) {
            showToast(`No buyers found for "${product}"`, 'error');
            return;
        }

        openComposeModal(null, null, 'all', product);
    }

    async function sendToSpecific(email, name, btnElement) {
        setButtonLoading(btnElement, true);
        
        try {
            const response = await fetch(`/api/send/${encodeURIComponent(email)}`, { method: 'POST' });
            const data = await response.json();
            
            if (response.ok && data.success) {
                showToast(`Presentation sent to ${name}`);
            } else {
                showToast(data.error || `Failed to send to ${name}`, "error");
            }
        } catch (error) {
            showToast("Network error. Request failed.", "error");
        } finally {
            setButtonLoading(btnElement, false);
        }
    }

    async function removeBuyer(email, name, btnElement) {
        setButtonLoading(btnElement, true);
        
        try {
            const response = await fetch(`/api/buyers/${encodeURIComponent(email)}`, {
                method: 'DELETE'
            });
            const data = await response.json();
            
            if (response.ok && data.success) {
                showToast(`Buyer ${name} removed`);
                fetchBuyers(); // Refresh table
            } else {
                showToast(data.error || "Failed to remove buyer", "error");
            }
        } catch (error) {
            showToast("Network error. Request failed.", "error");
        } finally {
            if (btnElement) setButtonLoading(btnElement, false);
        }
    }

    async function addBuyer(e) {
        e.preventDefault();

        const companyName = document.getElementById('newBuyerCompanyName').value.trim();
        const contactPerson = document.getElementById('newBuyerContactPerson').value.trim();
        const designation = document.getElementById('newBuyerDesignation').value.trim();
        const email = document.getElementById('newBuyerEmail').value.trim();
        const website = document.getElementById('newBuyerWebsite').value.trim();
        const country = document.getElementById('newBuyerCountry').value.trim();
        const sourcePlatform = document.getElementById('newBuyerSourcePlatform').value.trim();
        const productsInterestedIn = document.getElementById('newBuyerProducts').value.trim();

        if (!companyName || !email) {
            showToast("Company Name and Email are required", "error");
            return;
        }

        setButtonLoading(submitAddBuyerBtn, true);

        try {
            const response = await fetch('/api/buyers', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ companyName, contactPerson, designation, email, website, country, sourcePlatform, productsInterestedIn })
            });
            const data = await response.json();

            if (response.ok && data.success) {
                showToast(data.message);
                closeAddBuyerModal();
                addBuyerForm.reset();
                document.getElementById('newBuyerCountry').value = 'USA'; // Reset default
                fetchBuyers(); // Refresh the table
            } else {
                showToast(data.error || "Failed to add buyer", "error");
            }
        } catch (error) {
            showToast("Network error. Request failed.", "error");
        } finally {
            setButtonLoading(submitAddBuyerBtn, false);
        }
    }

    async function handleComposeSend(e) {
        e.preventDefault();

        const subject = composeSubject.value.trim();
        const body = composeBody.value;
        const mode = composeMode.value;

        setButtonLoading(submitComposeBtn, true);

        try {
            let response, data;

            const product = composeProduct?.value?.trim() || productFilter?.value?.trim() || '';

            if (mode === 'all') {
                if (!product) {
                    showToast('Product is required to send emails', 'error');
                    setButtonLoading(submitComposeBtn, false);
                    return;
                }
                response = await fetch('/api/send-all', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ subject, body, product })
                });
                data = await response.json();
                if (response.ok && data.success) {
                    showToast(`Sent ${data.totalSent} emails to ${data.totalMatched} "${data.product}" buyers. Failed: ${data.totalFailed}`);
                } else {
                    showToast(data.error || "Failed to send emails", "error");
                }
            } else {
                const email = composeTargetEmail.value;
                const name = composeTargetName.value;
                const buyerProduct = product || buyersList.find(b => b.email === email)?.productsInterestedIn?.split('|')[0]?.trim() || '';
                response = await fetch(`/api/send/${encodeURIComponent(email)}`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ subject, body, product: buyerProduct })
                });
                data = await response.json();
                if (response.ok && data.success) {
                    showToast(`Email sent to ${name}`);
                } else {
                    showToast(data.error || `Failed to send to ${name}`, "error");
                }
            }

            closeComposeModal();
        } catch (error) {
            showToast("Network error. Request failed.", "error");
        } finally {
            setButtonLoading(submitComposeBtn, false);
        }
    }

    // --- Full Page Email Composition Logic (emails.html) ---
    const fullComposeEmailForm = document.getElementById('fullComposeEmailForm');
    const fullComposeProduct = document.getElementById('fullComposeProduct');
    const fullComposeTarget = document.getElementById('fullComposeTarget');
    const fullComposeSubject = document.getElementById('fullComposeSubject');
    const fullComposeBody = document.getElementById('fullComposeBody');
    const submitFullComposeBtn = document.getElementById('submitFullComposeBtn');
    const productBuyerCount = document.getElementById('productBuyerCount');
    const productSuggestions = document.getElementById('productSuggestions');
    const emailFileInput = document.getElementById('emailFileInput');
    const emailFileDropArea = document.getElementById('emailFileDropArea');
    const emailSelectedFile = document.getElementById('emailSelectedFile');
    const emailFileNameText = document.getElementById('emailFileNameText');
    const emailRemoveFileBtn = document.getElementById('emailRemoveFileBtn');

    function getUniqueProducts() {
        const products = new Set();
        buyersList.forEach(buyer => {
            if (buyer.productsInterestedIn) {
                buyer.productsInterestedIn.split('|').forEach(p => {
                    const trimmed = p.trim();
                    if (trimmed) products.add(trimmed);
                });
            }
        });
        return [...products].sort();
    }

    function populateProductSuggestions() {
        if (!productSuggestions) return;
        productSuggestions.innerHTML = '';
        getUniqueProducts().forEach(product => {
            const option = document.createElement('option');
            option.value = product;
            productSuggestions.appendChild(option);
        });
    }

    function populateEmailDropdown() {
        if (!fullComposeTarget) return;

        const product = fullComposeProduct?.value?.trim() || '';
        const matchingBuyers = product ? getBuyersForProduct(product) : [];

        while (fullComposeTarget.options.length > 1) {
            fullComposeTarget.remove(1);
        }

        if (fullComposeTarget.options[0]) {
            fullComposeTarget.options[0].textContent = product
                ? `All buyers for "${product}" (${matchingBuyers.length})`
                : 'All buyers for this product';
        }

        matchingBuyers.forEach(buyer => {
            const option = document.createElement('option');
            option.value = buyer.email;
            option.textContent = `${buyer.companyName} - ${buyer.contactPerson || 'N/A'} (${buyer.email})`;
            fullComposeTarget.appendChild(option);
        });

        if (productBuyerCount) {
            if (!product) {
                productBuyerCount.textContent = 'Select a product to see matching buyers';
            } else if (matchingBuyers.length === 0) {
                productBuyerCount.textContent = `No buyers found for "${product}". Discover or import buyers first.`;
            } else {
                productBuyerCount.textContent = `${matchingBuyers.length} buyer${matchingBuyers.length === 1 ? '' : 's'} interested in "${product}"`;
            }
        }
    }

    function initEmailProductFromUrl() {
        if (!fullComposeProduct) return;
        const params = new URLSearchParams(window.location.search);
        const product = params.get('product');
        if (product) {
            fullComposeProduct.value = product;
            if (fullComposeSubject) {
                fullComposeSubject.value = `${product} Presentation`;
            }
            populateEmailDropdown();
        }
    }

    if (fullComposeProduct) {
        fullComposeProduct.addEventListener('input', populateEmailDropdown);
        fullComposeProduct.addEventListener('change', populateEmailDropdown);
    }

    function handleEmailFileSelect() {
        if (!emailFileInput) return;
        const file = emailFileInput.files[0];
        if (file && emailFileNameText && emailSelectedFile && emailFileDropArea) {
            emailFileNameText.textContent = file.name;
            emailSelectedFile.classList.remove('hidden');
            emailFileDropArea.style.display = 'none';
        }
    }

    function resetEmailFileInput() {
        if (!emailFileInput || !emailSelectedFile || !emailFileDropArea) return;
        emailFileInput.value = '';
        emailSelectedFile.classList.add('hidden');
        emailFileDropArea.style.display = 'block';
    }

    if (emailFileInput) {
        emailFileInput.addEventListener('change', handleEmailFileSelect);
    }

    if (emailRemoveFileBtn) {
        emailRemoveFileBtn.addEventListener('click', resetEmailFileInput);
    }

    if (emailFileDropArea) {
        ['dragenter', 'dragover', 'dragleave', 'drop'].forEach(eventName => {
            emailFileDropArea.addEventListener(eventName, (e) => {
                e.preventDefault();
                e.stopPropagation();
            });
        });

        ['dragenter', 'dragover'].forEach(eventName => {
            emailFileDropArea.addEventListener(eventName, () => {
                emailFileDropArea.classList.add('dragover');
            });
        });

        ['dragleave', 'drop'].forEach(eventName => {
            emailFileDropArea.addEventListener(eventName, () => {
                emailFileDropArea.classList.remove('dragover');
            });
        });

        emailFileDropArea.addEventListener('drop', (e) => {
            const files = e.dataTransfer.files;
            if (files.length && emailFileInput) {
                emailFileInput.files = files;
                handleEmailFileSelect();
            }
        });
    }

    if (fullComposeEmailForm) {
        fullComposeEmailForm.addEventListener('submit', async (e) => {
            e.preventDefault();

            const product = fullComposeProduct?.value?.trim();
            const targetEmail = fullComposeTarget.value;
            const subject = fullComposeSubject.value.trim();
            const body = fullComposeBody.value;
            const file = emailFileInput?.files[0];

            if (!product) {
                showToast('Please select a product. Emails are only sent to matching buyers.', 'error');
                return;
            }

            const matchingBuyers = getBuyersForProduct(product);
            if (matchingBuyers.length === 0) {
                showToast(`No buyers found for "${product}"`, 'error');
                return;
            }

            if (!file) {
                showToast("Please upload a file to attach", "error");
                return;
            }

            const formData = new FormData();
            formData.append('file', file);
            formData.append('subject', subject);
            formData.append('body', body);
            formData.append('product', product);

            setButtonLoading(submitFullComposeBtn, true);

            try {
                let response, data;

                if (targetEmail === 'all') {
                    response = await fetch('/api/send-all', {
                        method: 'POST',
                        body: formData
                    });
                    data = await response.json();
                    if (response.ok && data.success) {
                        showToast(`Sent ${data.totalSent} emails to ${data.totalMatched} "${data.product}" buyers. Failed: ${data.totalFailed}`);
                        fullComposeEmailForm.reset();
                        fullComposeTarget.value = 'all';
                        fullComposeProduct.value = product;
                        fullComposeSubject.value = `${product} Presentation`;
                        fullComposeBody.value = `Dear {name},\n\nPlease find attached our presentation. We look forward to connecting with you!\n\nBest regards`;
                        populateEmailDropdown();
                        resetEmailFileInput();
                    } else {
                        showToast(data.error || "Failed to send emails", "error");
                    }
                } else {
                    const selectedOption = fullComposeTarget.options[fullComposeTarget.selectedIndex];
                    const name = selectedOption.textContent.split(' (')[0];

                    response = await fetch(`/api/send/${encodeURIComponent(targetEmail)}`, {
                        method: 'POST',
                        body: formData
                    });
                    data = await response.json();
                    if (response.ok && data.success) {
                        showToast(`Email sent to ${name}`);
                        fullComposeEmailForm.reset();
                        fullComposeTarget.value = 'all';
                        fullComposeProduct.value = product;
                        fullComposeSubject.value = `${product} Presentation`;
                        fullComposeBody.value = `Dear {name},\n\nPlease find attached our presentation. We look forward to connecting with you!\n\nBest regards`;
                        populateEmailDropdown();
                        resetEmailFileInput();
                    } else {
                        showToast(data.error || `Failed to send to ${name}`, "error");
                    }
                }
            } catch (error) {
                showToast("Network error. Request failed.", "error");
            } finally {
                setButtonLoading(submitFullComposeBtn, false);
            }
        });
    }

    // --- Dashboard Specific Rendering ---
    function updateDashboardStats() {
        const countriesCount = document.getElementById('countriesCount');
        const recentBuyersList = document.getElementById('recentBuyersList');

        if (countriesCount) {
            const uniqueCountries = new Set();
            buyersList.forEach(b => {
                if (b.country && b.country.trim() !== '') {
                    uniqueCountries.add(b.country.trim().toLowerCase());
                }
            });
            countriesCount.textContent = uniqueCountries.size;
        }

        if (recentBuyersList) {
            recentBuyersList.innerHTML = '';
            // Get the last 4 buyers (assuming array order is insertion order, or we just reverse it)
            const recent = [...buyersList].reverse().slice(0, 4);
            
            if (recent.length === 0) {
                recentBuyersList.innerHTML = `<p class="text-muted text-sm text-center py-4">No buyers yet.</p>`;
                return;
            }

            recent.forEach((buyer, index) => {
                const item = document.createElement('div');
                item.className = 'recent-buyer-item fade-in';
                item.style.animationDelay = `${index * 0.1}s`;
                
                item.innerHTML = `
                    <div>
                        <p class="recent-buyer-name">${escapeHTML(buyer.companyName || 'No Company')}</p>
                        <p class="text-xs text-muted">${escapeHTML(buyer.contactPerson || 'No Contact')} &bull; ${escapeHTML(buyer.designation || 'No Title')} &bull; ${escapeHTML(buyer.country || 'No Country')}</p>
                    </div>
                    <a href="mailto:${escapeHTML(buyer.email)}" class="btn btn-outline btn-sm" title="Email directly">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"></path>
                            <polyline points="22,6 12,13 2,6"></polyline>
                        </svg>
                    </a>
                `;
                recentBuyersList.appendChild(item);
            });
        }
    }

    // --- UI Rendering ---
    function renderTable(buyers) {
        buyersTableBody.innerHTML = '';
        
        if (buyers.length === 0) {
            buyersTableBody.innerHTML = `
                <tr>
                    <td colspan="9" style="text-align: center; padding: 2rem; color: var(--text-muted);">
                        No buyers found.
                    </td>
                </tr>
            `;
            return;
        }

        buyers.forEach((buyer, index) => {
            const tr = document.createElement('tr');
            tr.style.animationDelay = `${index * 0.05}s`;
            tr.classList.add('fade-in');
            
            // Parse products into an array
            const products = buyer.productsInterestedIn 
                ? buyer.productsInterestedIn.split('|').map(p => p.trim()).filter(p => p)
                : [];
            const productsDisplay = products.length > 0 
                ? products.map(p => `<span class="product-tag">${escapeHTML(p)}</span>`).join(' ')
                : '<span style="color: var(--text-muted);">-</span>';
            
            tr.innerHTML = `
                <td><strong>${escapeHTML(buyer.companyName || '-')}</strong></td>
                <td>${escapeHTML(buyer.contactPerson || '-')}</td>
                <td>${escapeHTML(buyer.designation || '-')}</td>
                <td><a href="mailto:${escapeHTML(buyer.email)}" style="color: var(--primary); text-decoration: none;">${escapeHTML(buyer.email)}</a></td>
                <td><a href="${escapeHTML(buyer.website)}" target="_blank" style="color: var(--primary); text-decoration: none;" title="${escapeHTML(buyer.website)}">${escapeHTML(buyer.website ? buyer.website.replace(/https?:\/\/(www\.)?/, '') : '-')}</a></td>
                <td>${productsDisplay}</td>
                <td>${escapeHTML(buyer.country || '-')}</td>
                <td><span class="badge">${escapeHTML(buyer.sourcePlatform || '-')}</span></td>
                <td>
                    <div class="action-buttons">
                        <button class="btn-icon compose-email-btn" data-email="${escapeHTML(buyer.email)}" data-name="${escapeHTML(buyer.contactPerson || buyer.companyName)}" title="Compose custom email">
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"></path>
                                <polyline points="22,6 12,13 2,6"></polyline>
                            </svg>
                            Compose
                        </button>
                        <button class="btn-icon send-default-btn" data-email="${escapeHTML(buyer.email)}" data-name="${escapeHTML(buyer.contactPerson || buyer.companyName)}" title="Send default presentation">
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                <circle cx="12" cy="12" r="1"></circle>
                                <path d="M19.07 4.93L4.93 19.07"></path>
                                <path d="M4.93 4.93L19.07 19.07"></path>
                            </svg>
                            Send
                        </button>
                        <button class="btn-icon btn-danger remove-buyer-btn" data-email="${escapeHTML(buyer.email)}" data-name="${escapeHTML(buyer.companyName)}" title="Remove this buyer">
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                <polyline points="3 6 5 6 21 6"></polyline>
                                <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
                                <line x1="10" y1="11" x2="10" y2="17"></line>
                                <line x1="14" y1="11" x2="14" y2="17"></line>
                            </svg>
                            Delete
                        </button>
                    </div>
                </td>
            `;
            buyersTableBody.appendChild(tr);
        });

        // Add event listeners to dynamically created buttons
        document.querySelectorAll('.send-default-btn').forEach(btn => {
            btn.addEventListener('click', function() {
                sendToSpecific(this.dataset.email, this.dataset.name, this);
            });
        });

        document.querySelectorAll('.remove-buyer-btn').forEach(btn => {
            btn.addEventListener('click', function() {
                if (confirm(`Are you sure you want to remove ${this.dataset.name}?`)) {
                    removeBuyer(this.dataset.email, this.dataset.name, this);
                }
            });
        });

        document.querySelectorAll('.compose-email-btn').forEach(btn => {
            btn.addEventListener('click', function() {
                const buyer = buyersList.find(b => b.email === this.dataset.email);
                const product = buyer?.productsInterestedIn?.split('|')[0]?.trim() || productFilter?.value?.trim() || '';
                openComposeModal(this.dataset.email, this.dataset.name, 'single', product);
            });
        });
    }

    function renderError(message) {
        buyersTableBody.innerHTML = `
            <tr>
                <td colspan="9" style="text-align: center; padding: 2rem; color: var(--danger);">
                    ${message}
                </td>
            </tr>
        `;
    }

    // --- Helpers ---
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

    function setButtonLoading(btn, isLoading) {
        if (isLoading) {
            btn.classList.add('loading');
            btn.setAttribute('disabled', 'true');
        } else {
            btn.classList.remove('loading');
            btn.removeAttribute('disabled');
        }
    }

    // --- Search and Filter functionality ---
    function filterBuyers() {
        const searchTerm = (searchInput?.value || '').toLowerCase();
        const productTerm = (productFilter?.value || '').toLowerCase();
        
        const filtered = buyersList.filter(buyer => {
            // Check search term
            const matchesSearch = !searchTerm || 
                (buyer.companyName && buyer.companyName.toLowerCase().includes(searchTerm)) || 
                (buyer.contactPerson && buyer.contactPerson.toLowerCase().includes(searchTerm)) ||
                (buyer.designation && buyer.designation.toLowerCase().includes(searchTerm)) ||
                (buyer.email && buyer.email.toLowerCase().includes(searchTerm)) ||
                (buyer.website && buyer.website.toLowerCase().includes(searchTerm)) ||
                (buyer.country && buyer.country.toLowerCase().includes(searchTerm)) ||
                (buyer.sourcePlatform && buyer.sourcePlatform.toLowerCase().includes(searchTerm));
            
            // Check product filter (supports | or , separated lists)
            const matchesProduct = !productTerm ||
                parseProductListForFilter(buyer.productsInterestedIn).some(p =>
                    p.includes(productTerm) || productTerm.includes(p) || productsMatch(p, productTerm)
                );
            
            return matchesSearch && matchesProduct;
        });
        
        renderTable(filtered);
    }

    if (searchInput) {
        searchInput.addEventListener('input', filterBuyers);
    }
    
    if (productFilter) {
        productFilter.addEventListener('input', filterBuyers);
    }

    // --- Send All (opens compose) ---
    if (sendAllBtn) {
        sendAllBtn.addEventListener('click', sendToAll);
    }

    const generateEmailSummaryBtn = document.getElementById('generateEmailSummaryBtn');
    if (generateEmailSummaryBtn) {
        generateEmailSummaryBtn.addEventListener('click', sendToAll);
    }

    // --- Upload Modal Logic (if present) ---
    function openUploadModal(email, name) {
        if (!uploadModal) return;
        modalBuyerEmail.textContent = email;
        modalBuyerName.textContent = name;
        uploadModal.classList.remove('hidden');
        resetFileInput();
    }

    function closeUploadModal() {
        if (uploadModal) uploadModal.classList.add('hidden');
    }

    if (closeModalBtn) {
        closeModalBtn.addEventListener('click', closeUploadModal);
    }
    
    if (uploadModal) {
        uploadModal.addEventListener('click', (e) => {
            if (e.target === uploadModal) closeUploadModal();
        });
    }

    // --- Add Buyer Modal Logic ---
    if (addBuyerBtn) {
        addBuyerBtn.addEventListener('click', () => {
            if (addBuyerModal) addBuyerModal.classList.remove('hidden');
        });
    }

    function closeAddBuyerModal() {
        if (addBuyerModal) addBuyerModal.classList.add('hidden');
    }

    if (closeAddBuyerModalBtn) {
        closeAddBuyerModalBtn.addEventListener('click', closeAddBuyerModal);
    }

    if (addBuyerModal) {
        addBuyerModal.addEventListener('click', (e) => {
            if (e.target === addBuyerModal) closeAddBuyerModal();
        });
    }

    if (addBuyerForm) {
        addBuyerForm.addEventListener('submit', addBuyer);
    }

    // --- Compose Email Modal Logic ---
    function openComposeModal(email, name, mode, product = '') {
        if (!composeModal) return;
        composeMode.value = mode;
        if (composeProduct) composeProduct.value = product;

        if (mode === 'all') {
            const matching = product ? getBuyersForProduct(product) : [];
            composeRecipientLabel.textContent = product
                ? `All "${product}" buyers (${matching.length})`
                : `All Buyers (${buyersList.length})`;
            composeTargetEmail.value = '';
            composeTargetName.value = '';
        } else {
            composeRecipientLabel.textContent = `${name} (${email})`;
            composeTargetEmail.value = email;
            composeTargetName.value = name;
        }

        // Reset to defaults
        composeSubject.value = 'Singing Bowl Presentation';
        composeBody.value = `Dear {name},\n\nPlease find attached our presentation. We look forward to connecting with you!\n\nBest regards`;

        composeModal.classList.remove('hidden');
    }

    function closeComposeModal() {
        if (composeModal) composeModal.classList.add('hidden');
    }

    if (closeComposeModalBtn) {
        closeComposeModalBtn.addEventListener('click', closeComposeModal);
    }

    if (composeModal) {
        composeModal.addEventListener('click', (e) => {
            if (e.target === composeModal) closeComposeModal();
        });
    }

    if (composeEmailForm) {
        composeEmailForm.addEventListener('submit', handleComposeSend);
    }

    // --- File Drag and Drop Logic ---
    if (fileDropArea) {
        ['dragenter', 'dragover', 'dragleave', 'drop'].forEach(eventName => {
            fileDropArea.addEventListener(eventName, preventDefaults, false);
        });

        function preventDefaults(e) {
            e.preventDefault();
            e.stopPropagation();
        }

        ['dragenter', 'dragover'].forEach(eventName => {
            fileDropArea.addEventListener(eventName, () => {
                fileDropArea.classList.add('dragover');
            }, false);
        });

        ['dragleave', 'drop'].forEach(eventName => {
            fileDropArea.addEventListener(eventName, () => {
                fileDropArea.classList.remove('dragover');
            }, false);
        });

        fileDropArea.addEventListener('drop', (e) => {
            const dt = e.dataTransfer;
            const files = dt.files;
            if (customFileInput) {
                customFileInput.files = files;
                handleFileSelect();
            }
        });
    }

    if (customFileInput) {
        customFileInput.addEventListener('change', handleFileSelect);
    }

    function handleFileSelect() {
        if (!customFileInput) return;
        const file = customFileInput.files[0];
        if (file && fileNameText && selectedFileName && fileDropArea) {
            fileNameText.textContent = file.name;
            selectedFileName.classList.remove('hidden');
            fileDropArea.style.display = 'none';
        }
    }

    function resetFileInput() {
        if (!customFileInput || !selectedFileName || !fileDropArea) return;
        customFileInput.value = '';
        selectedFileName.classList.add('hidden');
        fileDropArea.style.display = 'block';
    }

    // --- Keyboard: Escape closes modals ---
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            closeUploadModal();
            closeAddBuyerModal();
            closeComposeModal();
        }
    });
});
