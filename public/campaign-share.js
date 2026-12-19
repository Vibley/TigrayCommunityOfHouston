const sharePanel = document.querySelector('.campaign-share');
const campaignLink = sharePanel.querySelector('input');
const feedback = sharePanel.querySelector('[role="status"]');

sharePanel.querySelector('#copy-campaign').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(campaignLink.value);
    campaignLink.hidden = true;
    feedback.textContent = 'Campaign link copied!';
  } catch {
    campaignLink.hidden = false;
    feedback.textContent = 'Select and copy the campaign link below.';
    campaignLink.focus();
    campaignLink.select();
  }
});
