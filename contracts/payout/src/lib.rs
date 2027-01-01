#![no_std]
//! QuarkPay payout: the account that a channel pays when the service belongs to
//! someone else. There is one contract per provider, and its terms never change.
//!
//! `claim` collects from the channel and, in the same transaction, sends the
//! money to the owner and the fee to QuarkPay. QuarkPay starts the claim and
//! pays for the network, but it can't send the owner's part anywhere else.

use soroban_sdk::{
    contract, contractclient, contracterror, contractevent, contractimpl, contracttype,
    panic_with_error, token::TokenClient, Address, BytesN, Env,
};

/// Highest fee a contract can be created with: 10%.
pub const MAX_FEE_BPS: u32 = 1_000;
const BPS: i128 = 10_000;
const DAY_IN_LEDGERS: u32 = 17_280;

/// The only function of the channel that this contract calls.
#[contractclient(name = "ChannelClient")]
pub trait Channel {
    fn claim(
        env: Env,
        id: BytesN<32>,
        blocks: u32,
        signature: BytesN<64>,
        key: BytesN<32>,
    ) -> i128;
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Terms {
    /// Who gets the money of every claim.
    pub owner: Address,
    pub channel: Address,
    pub token: Address,
    pub fee_to: Address,
    /// Hundredths of a percent of every claim, rounded down.
    pub fee_bps: u32,
}

#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    Terms,
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    // Starts after the errors of the channel, so a failed claim names one cause.
    FeeTooHigh = 101,
}

#[contractevent]
pub struct Paid {
    #[topic]
    pub id: BytesN<32>,
    #[topic]
    pub owner: Address,
    pub amount: i128,
    pub fee: i128,
}

#[contract]
pub struct PayoutContract;

#[contractimpl]
impl PayoutContract {
    pub fn __constructor(env: Env, terms: Terms) {
        if terms.fee_bps > MAX_FEE_BPS {
            panic_with_error!(&env, Error::FeeTooHigh);
        }
        env.storage().instance().set(&DataKey::Terms, &terms);
    }

    /// Anyone can call it: the channel asks for the buyer's voucher and for the
    /// key, and the money has only one way to go. Returns what the owner got.
    pub fn claim(
        env: Env,
        id: BytesN<32>,
        blocks: u32,
        signature: BytesN<64>,
        key: BytesN<32>,
    ) -> i128 {
        let terms = Self::terms(env.clone());
        env.storage()
            .instance()
            .extend_ttl(30 * DAY_IN_LEDGERS, 60 * DAY_IN_LEDGERS);

        let paid = ChannelClient::new(&env, &terms.channel).claim(&id, &blocks, &signature, &key);
        let fee = paid * i128::from(terms.fee_bps) / BPS;
        let amount = paid - fee;

        let token = TokenClient::new(&env, &terms.token);
        let here = env.current_contract_address();
        token.transfer(&here, &terms.owner, &amount);
        if fee > 0 {
            token.transfer(&here, &terms.fee_to, &fee);
        }
        Paid {
            id,
            owner: terms.owner,
            amount,
            fee,
        }
        .publish(&env);
        amount
    }

    pub fn terms(env: Env) -> Terms {
        env.storage().instance().get(&DataKey::Terms).unwrap()
    }
}

#[cfg(test)]
mod test;
