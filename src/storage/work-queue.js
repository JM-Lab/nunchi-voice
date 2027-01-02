export function createWorkQueue({ before = () => {}, close }) {
  let lastWork = null;

  function inOrder(work) {
    lastWork = Promise.resolve(lastWork ?? before()).then(work);
    return lastWork;
  }

  async function closeInOrder() {
    if (lastWork) await inOrder(close);
  }

  return { inOrder, close: closeInOrder };
}
