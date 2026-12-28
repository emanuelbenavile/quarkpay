#![no_std]
//! QuarkPay channel: the provider is paid for a block of an AI answer
//! only by publishing the key that opens that block, in the same transaction.
//!
//! The provider picks a random last key and hashes it backwards:
//! `key[n] -> ... -> key[2] -> key[1] -> anchor`. Block `i` is encrypted with a
//! key derived from `key[i]`. The buyer deposits a cap, then signs one
//! cumulative voucher per block off chain.

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, token::TokenClient,
    xdr::ToXdr, Address, Bytes, BytesN, Env,
};

/// Longest channel. Bounds the hashing a single claim can need.
pub const MAX_BLOCKS: u32 = 1_000;
/// Longest time a deposit can be locked, in seconds.
pub const MAX_DURATION: u64 = 7 * 24 * 60 * 60;
/// First bytes of every voucher, so its signature is valid for nothing else.
pub const VOUCHER_TAG: &[u8] = b"quarkpay/voucher/v1";

const SECONDS_PER_LEDGER: u64 = 5;
const DAY_IN_LEDGERS: u32 = 17_280;
/// Extra storage life after the deadline, so the buyer has time to recover.
const RECOVERY_LEDGERS: u32 = 7 * DAY_IN_LEDGERS;

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Terms {
    pub buyer: Address,
    pub provider: Address,
    pub token: Address,
    /// ed25519 public key that signs the vouchers. Not the buyer's wallet.
    pub session_key: BytesN<32>,
    /// `sha256(key[1])`, chosen by the provider. Use a fresh one per channel.
    pub anchor: BytesN<32>,
    pub price_per_block: i128,
    pub max_blocks: u32,
    /// Unix seconds. Claims stop here and recovery starts.
    pub deadline: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Channel {
    pub terms: Terms,
    /// Last key published. Starts as the anchor.
    pub last_key: BytesN<32>,
    pub claimed_blocks: u32,
}

#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    Channel(BytesN<32>),
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    ChannelNotFound = 1,
    InvalidPrice = 2,
    InvalidBlocks = 3,
    InvalidDeadline = 4,
    DepositOverflow = 5,
    NothingToClaim = 6,
    OverCap = 7,
    Expired = 8,
    NotExpired = 9,
    WrongKey = 10,
    ChannelExists = 11,
}

#[contractevent]
pub struct Opened {
    #[topic]
    pub id: BytesN<32>,
    #[topic]
    pub buyer: Address,
    #[topic]
    pub provider: Address,
    pub anchor: BytesN<32>,
    pub price_per_block: i128,
    pub max_blocks: u32,
    pub deadline: u64,
}

/// Payment and delivery are this one event: `key` opens every block up to
/// `blocks`, because hashing it yields the earlier keys.
#[contractevent]
pub struct KeyRevealed {
    #[topic]
    pub id: BytesN<32>,
    pub blocks: u32,
    pub key: BytesN<32>,
    pub paid: i128,
}

#[contractevent]
pub struct Recovered {
    #[topic]
    pub id: BytesN<32>,
    pub amount: i128,
}

#[contract]
pub struct ChannelContract;

#[contractimpl]
impl ChannelContract {
    /// Deposits `price_per_block * max_blocks` from the buyer and returns the
    /// channel id, `sha256` of the terms as XDR. With no shared counter, buyers
    /// can open at the same moment. An id is never used twice: `recover` deletes
    /// a channel only from its deadline on, when `open` rejects those terms.
    pub fn open(env: Env, terms: Terms) -> Result<BytesN<32>, Error> {
        terms.buyer.require_auth();
        if terms.price_per_block <= 0 {
            return Err(Error::InvalidPrice);
        }
        if terms.max_blocks == 0 || terms.max_blocks > MAX_BLOCKS {
            return Err(Error::InvalidBlocks);
        }
        let now = env.ledger().timestamp();
        if terms.deadline <= now || terms.deadline - now > MAX_DURATION {
            return Err(Error::InvalidDeadline);
        }
        let deposit = terms
            .price_per_block
            .checked_mul(terms.max_blocks as i128)
            .ok_or(Error::DepositOverflow)?;

        let id = env.crypto().sha256(&terms.clone().to_xdr(&env)).to_bytes();
        let key = DataKey::Channel(id.clone());
        if env.storage().persistent().has(&key) {
            return Err(Error::ChannelExists);
        }
        let channel = Channel {
            last_key: terms.anchor.clone(),
            claimed_blocks: 0,
            terms: terms.clone(),
        };
        env.storage().persistent().set(&key, &channel);
        let life = ((terms.deadline - now) / SECONDS_PER_LEDGER) as u32 + RECOVERY_LEDGERS;
        env.storage().persistent().extend_ttl(&key, life, life);

        TokenClient::new(&env, &terms.token).transfer(
            &terms.buyer,
            env.current_contract_address(),
            &deposit,
        );
        Opened {
            id: id.clone(),
            buyer: terms.buyer,
            provider: terms.provider,
            anchor: terms.anchor,
            price_per_block: terms.price_per_block,
            max_blocks: terms.max_blocks,
            deadline: terms.deadline,
        }
        .publish(&env);
        Ok(id)
    }

    /// Pays the provider for every block up to `blocks` not yet paid, and
    /// publishes `key`. Either both happen or neither does. Returns the payment.
    pub fn claim(
        env: Env,
        id: BytesN<32>,
        blocks: u32,
        signature: BytesN<64>,
        key: BytesN<32>,
    ) -> Result<i128, Error> {
        let mut channel = load(&env, &id)?;
        channel.terms.provider.require_auth();
        if env.ledger().timestamp() >= channel.terms.deadline {
            return Err(Error::Expired);
        }
        if blocks <= channel.claimed_blocks {
            return Err(Error::NothingToClaim);
        }
        if blocks > channel.terms.max_blocks {
            return Err(Error::OverCap);
        }
        // Panics when the signature is not valid.
        env.crypto().ed25519_verify(
            &channel.terms.session_key,
            &Self::voucher_message(env.clone(), id.clone(), blocks),
            &signature,
        );

        let new_blocks = blocks - channel.claimed_blocks;
        let mut hash = key.clone();
        for _ in 0..new_blocks {
            hash = env.crypto().sha256(&hash.into()).to_bytes();
        }
        if hash != channel.last_key {
            return Err(Error::WrongKey);
        }

        channel.last_key = key.clone();
        channel.claimed_blocks = blocks;
        env.storage()
            .persistent()
            .set(&DataKey::Channel(id.clone()), &channel);

        let paid = channel.terms.price_per_block * new_blocks as i128;
        TokenClient::new(&env, &channel.terms.token).transfer(
            &env.current_contract_address(),
            &channel.terms.provider,
            &paid,
        );
        KeyRevealed {
            id,
            blocks,
            key,
            paid,
        }
        .publish(&env);
        Ok(paid)
    }

    /// From the deadline on, returns to the buyer everything that was not
    /// claimed and deletes the channel. Returns the amount.
    pub fn recover(env: Env, id: BytesN<32>) -> Result<i128, Error> {
        let channel = load(&env, &id)?;
        channel.terms.buyer.require_auth();
        if env.ledger().timestamp() < channel.terms.deadline {
            return Err(Error::NotExpired);
        }
        env.storage()
            .persistent()
            .remove(&DataKey::Channel(id.clone()));

        let left = channel.terms.max_blocks - channel.claimed_blocks;
        let amount = channel.terms.price_per_block * left as i128;
        if amount > 0 {
            TokenClient::new(&env, &channel.terms.token).transfer(
                &env.current_contract_address(),
                &channel.terms.buyer,
                &amount,
            );
        }
        Recovered { id, amount }.publish(&env);
        Ok(amount)
    }

    pub fn get(env: Env, id: BytesN<32>) -> Result<Channel, Error> {
        load(&env, &id)
    }

    /// Exact bytes the session key signs: tag, network id, this contract's
    /// address as XDR, channel id and block count (big endian).
    pub fn voucher_message(env: Env, id: BytesN<32>, blocks: u32) -> Bytes {
        let mut message = Bytes::from_slice(&env, VOUCHER_TAG);
        message.append(&env.ledger().network_id().into());
        message.append(&env.current_contract_address().to_xdr(&env));
        message.append(&id.into());
        message.extend_from_array(&blocks.to_be_bytes());
        message
    }
}

fn load(env: &Env, id: &BytesN<32>) -> Result<Channel, Error> {
    env.storage()
        .persistent()
        .get(&DataKey::Channel(id.clone()))
        .ok_or(Error::ChannelNotFound)
}

#[cfg(test)]
mod test;
