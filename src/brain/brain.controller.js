// ===============================================
// File: src/brain/brain.controller.js
// Purpose: Exposes brain start, stop, pause and status operations
// ===============================================

export class BrainController {
 constructor({ brainEngine }) {
  if (!brainEngine) {
   throw new Error('Brain engine is required.');
  }
  
  this.brainEngine = brainEngine;
 }
 
 async start(req, res, next) {
  try {
   const result = await this.brainEngine.start();
   
   return res.status(200).json({
    success: true,
    message: 'TRADING-BRAIN started successfully in the configured runtime mode.',
    data: result
   });
  } catch (error) {
   return next(error);
  }
 }
 
 async stop(req, res, next) {
  try {
   const reason = req.body?.reason ?? 'Dashboard stop request';
   
   const result = await this.brainEngine.stop(reason);
   
   return res.status(200).json({
    success: true,
    message: 'TRADING-BRAIN stopped.',
    data: result
   });
  } catch (error) {
   return next(error);
  }
 }
 
 async pause(req, res, next) {
  try {
   const reason = req.body?.reason ?? 'Dashboard pause request';
   
   const result = await this.brainEngine.pause(reason);
   
   return res.status(200).json({
    success: true,
    message: 'TRADING-BRAIN paused.',
    data: result
   });
  } catch (error) {
   return next(error);
  }
 }
 
 async resume(req, res, next) {
  try {
   const result = await this.brainEngine.resume();
   
   return res.status(200).json({
    success: true,
    message: 'TRADING-BRAIN resumed successfully in the configured runtime mode.',
    data: result
   });
  } catch (error) {
   return next(error);
  }
 }
 
 async status(req, res, next) {
  try {
   const result = this.brainEngine.getStatus();
   
   return res.status(200).json({
    success: true,
    data: result
   });
  } catch (error) {
   return next(error);
  }
 }
 
 async processCandle(req, res, next) {
  try {
   const { symbol, candleId } = req.body ?? {};
   
   const result = await this.brainEngine.processClosedM5Candle({
    symbol,
    candleId
   });
   
   return res.status(200).json({
    success: true,
    data: result
   });
  } catch (error) {
   return next(error);
  }
 }
}

export default BrainController;