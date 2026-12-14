const statusText = document.querySelector("#provider");
try {
  window.Paddle.Environment.set("sandbox");
  window.Paddle.Initialize({
    token: statusText.dataset.token,
    eventCallback: (event) => {
      const messages = {
        "checkout.completed":
          "Checkout complete. Return to your subscription to check confirmation.",
        "checkout.closed":
          "Checkout closed. Check your subscription before trying again.",
        "checkout.error":
          "Checkout failed to open. Return to your subscription and retry.",
        "checkout.payment.failed":
          "Payment failed. Review your sandbox details and retry.",
      };
      if (messages[event.name]) statusText.textContent = messages[event.name];
    },
  });
  statusText.textContent =
    "If checkout does not appear, return to your subscription and check the payment link.";
} catch {
  statusText.textContent =
    "Sandbox checkout is unavailable. Check your connection and retry.";
}
