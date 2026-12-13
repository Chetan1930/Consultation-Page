const PLANS = {
    clarity: {
        key: 'clarity',
        name: '30-Min Clarity Call',
        price: '₹999'
    },
    deepdive: {
        key: 'deepdive',
        name: '60-Min Deep Dive Strategy',
        price: '₹1,999'
    }
};

const state = {
    step: 1,
    planKey: 'clarity',
    dates: [],
    selectedDateIndex: 0,
    selectedTimeLabel: '',
    formData: null,
    bookingId: ''
};

const AVATAR_SOURCE = 'https://unavatar.io/youtube/Rational_Mishra';

function byId(id) {
    return document.getElementById(id);
}

function setHidden(id, hidden) {
    byId(id).classList.toggle('hidden', hidden);
}

function setAlert(id, message, visible = true) {
    const alert = byId(id);
    if (message) {
        const messageNode = byId(`${id}-msg`) || alert.querySelector('span');
        if (messageNode) messageNode.textContent = message;
    }
    alert.classList.toggle('hidden', !visible);
}

async function apiRequest(path, options = {}) {
    const response = await fetch(`/api${path}`, {
        ...options,
        headers: {
            Accept: 'application/json',
            ...(options.body ? { 'Content-Type': 'application/json' } : {}),
            ...(options.headers || {})
        }
    });

    let payload = {};
    try {
        payload = await response.json();
    } catch {
        payload = {};
    }

    if (!response.ok) {
        const error = new Error(payload.error || 'Something went wrong. Please try again.');
        error.status = response.status;
        throw error;
    }

    return payload;
}

function loadCreatorAvatar() {
    const probe = new Image();
    probe.onload = () => {
        if (probe.naturalWidth <= 20) return;
        document.querySelectorAll('[data-creator-img]').forEach(img => {
            img.src = AVATAR_SOURCE;
            img.style.display = 'block';
        });
        document.querySelectorAll('[data-creator-fallback]').forEach(el => {
            el.style.display = 'none';
        });
    };
    probe.src = AVATAR_SOURCE;
}

async function loadAvailability() {
    try {
        const payload = await apiRequest('/availability');
        state.dates = payload.dates || [];

        if (!state.dates.length) {
            throw new Error('No upcoming slots are available right now.');
        }

        const currentDate = state.dates[state.selectedDateIndex];
        const currentSlot = currentDate?.slots?.find(slot => slot.label === state.selectedTimeLabel && slot.available);
        if (!currentSlot) {
            state.selectedDateIndex = 0;
            const firstDateWithSlot = state.dates.findIndex(date => date.slots.some(slot => slot.available));
            if (firstDateWithSlot >= 0) state.selectedDateIndex = firstDateWithSlot;
            state.selectedTimeLabel = state.dates[state.selectedDateIndex].slots.find(slot => slot.available)?.label || '';
        }

        renderDateStrip();
        renderTimeGrid();
        syncRecaps();
        setAlert('step2-alert', '', false);
    } catch (error) {
        setAlert('step2-alert', error.message, true);
    }
}

function renderDateStrip() {
    const container = byId('date-strip');
    container.innerHTML = state.dates.map((item, index) => `
        <button type="button" class="date-pill ${index === state.selectedDateIndex ? 'selected' : ''}" data-date-index="${index}">
            <span class="date-day">${item.dayName}</span>
            <span class="date-num">${item.dayNum}</span>
            <span class="date-month">${item.monthName}</span>
        </button>
    `).join('');

    container.querySelectorAll('[data-date-index]').forEach(button => {
        button.addEventListener('click', () => selectDate(Number(button.dataset.dateIndex)));
    });
}

function renderTimeGrid() {
    const container = byId('time-grid');
    const date = state.dates[state.selectedDateIndex];
    const slots = date?.slots || [];

    container.innerHTML = slots.map(slot => `
        <button type="button" class="time-slot ${slot.label === state.selectedTimeLabel && slot.available ? 'selected' : ''}" data-time-label="${slot.label}" ${slot.available ? '' : 'disabled'}>
            <span>${slot.label} IST</span>
        </button>
    `).join('');

    container.querySelectorAll('[data-time-label]:not(:disabled)').forEach(button => {
        button.addEventListener('click', () => selectTime(button.dataset.timeLabel));
    });
}

function selectPlan(key) {
    if (!PLANS[key]) return;
    state.planKey = key;
    byId('plan-card-clarity').classList.toggle('selected', key === 'clarity');
    byId('plan-card-deepdive').classList.toggle('selected', key === 'deepdive');
    syncRecaps();
}

function selectDate(index) {
    const date = state.dates[index];
    if (!date) return;
    state.selectedDateIndex = index;
    const selectedSlot = date.slots.find(slot => slot.label === state.selectedTimeLabel && slot.available);
    state.selectedTimeLabel = selectedSlot?.label || date.slots.find(slot => slot.available)?.label || '';
    setAlert('step2-alert', '', false);
    renderDateStrip();
    renderTimeGrid();
    syncRecaps();
}

function selectTime(label) {
    const date = state.dates[state.selectedDateIndex];
    if (!date?.slots.some(slot => slot.label === label && slot.available)) return;
    state.selectedTimeLabel = label;
    setAlert('step2-alert', '', false);
    renderTimeGrid();
    syncRecaps();
}

function syncRecaps() {
    const plan = PLANS[state.planKey];
    const date = state.dates[state.selectedDateIndex];
    const dateLabel = date?.fullLabel || 'Select a date';
    const timeLabel = state.selectedTimeLabel || 'Select a time';

    byId('step1-recap').textContent = `${plan.name} (${plan.price})`;
    byId('step2-plan-pill').textContent = `${plan.name} • ${plan.price}`;
    byId('step3-summary-pill').textContent = `${plan.name} (${plan.price}) • ${dateLabel} at ${timeLabel} IST`;
    byId('confirm-btn-label').textContent = `Continue to Payment (${plan.price})`;
    byId('mobile-bar-plan').textContent = `${plan.name} • ${plan.price}`;
    byId('payment-amount').textContent = `Amount: ${plan.price}`;
}

function goToStep(stepNumber) {
    if (stepNumber === 3 && !state.selectedTimeLabel) {
        goToStep(2);
        setAlert('step2-alert', 'Please select an available IST time slot to continue.', true);
        return;
    }

    state.step = stepNumber;
    byId('wizard-step-badge').textContent = `Step ${stepNumber} of 3`;

    [1, 2, 3].forEach(number => {
        const panelId = number === 3 ? 'booking-form' : `panel-step-${number}`;
        byId(panelId).classList.toggle('hidden', number !== stepNumber);
        const tab = byId(`step-tab-${number}`);
        const circle = byId(`step-circle-${number}`);
        tab.classList.remove('active', 'completed');

        if (number < stepNumber) {
            tab.classList.add('completed');
            circle.textContent = '✓';
        } else if (number === stepNumber) {
            tab.classList.add('active');
            circle.textContent = String(number);
        } else {
            circle.textContent = String(number);
        }
    });

    syncRecaps();
    const booking = byId('booking');
    window.scrollTo({ top: booking.getBoundingClientRect().top + window.scrollY - 82, behavior: 'smooth' });
}

function proceedToStep3() {
    if (!state.selectedTimeLabel) {
        setAlert('step2-alert', 'Please select an available IST time slot to continue.', true);
        return;
    }
    goToStep(3);
}

function openPaymentModal() {
    byId('payment-complete').checked = false;
    byId('payment-reference').value = '';
    setAlert('payment-alert', '', false);
    byId('payment-modal').classList.add('open');
}

function closePaymentModal() {
    byId('payment-modal').classList.remove('open');
}

function readFormData() {
    const form = byId('booking-form');
    if (!form.checkValidity()) {
        form.reportValidity();
        return null;
    }

    const email = byId('input-email').value.trim();
    if (!email.includes('@')) {
        setAlert('step3-alert', 'Please enter a valid email address.', true);
        return null;
    }

    const date = state.dates[state.selectedDateIndex];
    if (!date || !state.selectedTimeLabel) {
        goToStep(2);
        setAlert('step2-alert', 'Please select an available date and time.', true);
        return null;
    }

    return {
        name: byId('input-name').value.trim(),
        email,
        phone: byId('input-phone').value.trim(),
        topic: byId('input-topic').value,
        context: byId('input-context').value.trim(),
        sessionDate: date.date,
        timeLabel: state.selectedTimeLabel
    };
}

byId('booking-form').addEventListener('submit', event => {
    event.preventDefault();
    const formData = readFormData();
    if (!formData) return;
    setAlert('step3-alert', '', false);
    state.formData = formData;
    openPaymentModal();
});

async function confirmPaidBooking() {
    const button = document.querySelector('#payment-modal .btn-primary');
    const reference = byId('payment-reference').value.trim();

    if (!byId('payment-complete').checked) {
        setAlert('payment-alert', 'Please complete the payment and tick the acknowledgement before continuing.', true);
        return;
    }

    if (reference.length < 4) {
        setAlert('payment-alert', 'Please enter the UPI transaction reference shown in your payment app.', true);
        byId('payment-reference').focus();
        return;
    }

    if (!state.formData) {
        closePaymentModal();
        goToStep(3);
        return;
    }

    button.disabled = true;
    button.textContent = 'Submitting booking request…';
    setAlert('payment-alert', '', false);

    try {
        const payload = await apiRequest('/bookings', {
            method: 'POST',
            body: JSON.stringify({
                planKey: state.planKey,
                ...state.formData,
                paymentReference: reference,
                paymentAcknowledged: true
            })
        });

        state.bookingId = payload.bookingId;
        const plan = PLANS[state.planKey];
        byId('modal-booking-id').textContent = payload.bookingId;
        byId('modal-plan').textContent = `${plan.name} (${plan.price})`;
        byId('modal-datetime').textContent = `${state.dates[state.selectedDateIndex].fullLabel} • ${state.selectedTimeLabel} IST`;
        byId('modal-attendee').textContent = `${state.formData.name} (${state.formData.email})`;
        byId('modal-topic').textContent = state.formData.topic;
        byId('modal-payment-status').textContent = 'Pending verification';

        closePaymentModal();
        byId('confirm-modal').classList.add('open');
    } catch (error) {
        if (error.status === 409) {
            closePaymentModal();
            goToStep(2);
            await loadAvailability();
            setAlert('step2-alert', 'That slot was just booked by someone else. Please choose another available time.', true);
        } else {
            setAlert('payment-alert', error.message, true);
        }
    } finally {
        button.disabled = false;
        button.textContent = 'I’ve Paid — Continue to Confirmation';
    }
}

function closeConfirmModal() {
    byId('confirm-modal').classList.remove('open');
    byId('payment-complete').checked = false;
    byId('payment-reference').value = '';
    byId('booking-form').reset();
    state.formData = null;
    goToStep(1);
    loadAvailability();
}

function toggleFaq(button) {
    button.closest('.faq-item').classList.toggle('open');
}

function setupMobileMenu() {
    const toggle = byId('menu-toggle');
    const menu = byId('nav-menu');
    if (!toggle || !menu) return;

    toggle.addEventListener('click', () => {
        const isOpen = toggle.getAttribute('aria-expanded') === 'true';
        toggle.setAttribute('aria-expanded', String(!isOpen));
        toggle.setAttribute('aria-label', isOpen ? 'Open navigation menu' : 'Close navigation menu');
        menu.classList.toggle('open', !isOpen);
    });

    menu.querySelectorAll('a').forEach(link => link.addEventListener('click', () => {
        toggle.setAttribute('aria-expanded', 'false');
        toggle.setAttribute('aria-label', 'Open navigation menu');
        menu.classList.remove('open');
    }));
}

function setupMobileBarObserver() {
    const bar = byId('mobile-bar');
    const booking = byId('booking');
    if (!bar || !booking || !('IntersectionObserver' in window)) return;

    const observer = new IntersectionObserver(entries => {
        entries.forEach(entry => bar.classList.toggle('hidden-bar', entry.isIntersecting));
    }, { threshold: 0.15 });
    observer.observe(booking);
}

Object.assign(window, {
    closeConfirmModal,
    closePaymentModal,
    confirmPaidBooking,
    goToStep,
    proceedToStep3,
    selectDate,
    selectPlan,
    selectTime,
    toggleFaq
});

window.addEventListener('DOMContentLoaded', async () => {
    setupMobileMenu();
    setupMobileBarObserver();
    loadCreatorAvatar();
    syncRecaps();
    await loadAvailability();
});
