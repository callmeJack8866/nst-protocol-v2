type SellerOrderMethod = {
  (...args: unknown[]): Promise<{ wait: () => Promise<unknown> }>;
  staticCall: (...args: unknown[]) => Promise<unknown>;
};

export async function submitSellerOrderTransaction(
  createSellerOrder: SellerOrderMethod,
  args: readonly unknown[],
  gasLimit: bigint,
) {
  await createSellerOrder.staticCall(...args);
  const tx = await createSellerOrder(...args, { gasLimit });
  return tx.wait();
}
