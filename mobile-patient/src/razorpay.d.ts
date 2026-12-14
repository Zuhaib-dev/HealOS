declare module "react-native-razorpay" {
  const RazorpayCheckout: {
    open(options: {
      key: string;
      order_id: string;
      amount: number;
      currency: "INR";
      name: string;
      description: string;
    }): Promise<unknown>;
  };
  export default RazorpayCheckout;
}
