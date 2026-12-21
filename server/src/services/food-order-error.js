export class FoodOrderError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
