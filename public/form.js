const form = document.querySelector('[data-async-form]');
const status = document.querySelector('#form-status');
const submit = form?.querySelector('button');

form?.addEventListener('submit', async event => {
  event.preventDefault();
  submit.disabled = true;
  status.classList.remove('membership-receipt');
  status.textContent = 'Sending…';
  try {
    const response = await fetch(form.action, {
      method: 'POST',
      body: new URLSearchParams(new FormData(form))
    });
    const result = await response.json();
    status.textContent = result.message;
    if (response.ok) {
      form.reset();
      const receipt = form.querySelector('#membership-receipt');
      if (receipt) {
        status.classList.add('membership-receipt');
        status.replaceChildren(receipt.content.cloneNode(true));
        status.focus({preventScroll:true});
        status.scrollIntoView({block:'center'});
      }
    }
  } catch {
    status.textContent = 'Unable to submit the form. Please try again.';
  } finally {
    submit.disabled = false;
  }
});
