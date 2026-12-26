//! A pressure check for the current host, independent of server claims.
//! ComfyUI is a separate user-managed process. These are conservative
//! admission estimates, not an allocation limit on Python, CUDA or Windows.
use super::*;
use crate::runtime::memory::{HEADROOM, has_room};

const LOW: &str = "Memoria disponibile insufficiente. Chiudi altre app o riduci la generazione";

fn estimates(recipe: Recipe, options: &Options) -> (u64, u64) {
    // Allow for a decoded RGB float batch and its staging copy. This scales
    // with frame count and resolution. Before loading, reserve one copy of
    // each pinned file for possible offload to host RAM. Once admitted, do
    // not count those same weights again in the low-memory stop condition.
    let staging = u64::from(options.width)
        * u64::from(options.height)
        * u64::from(options.frames)
        * 3
        * 4
        * 2;
    let running = HEADROOM + staging;
    let weights = recipe.weights().iter().map(|w| w.bytes).sum::<u64>();
    (weights + running, running)
}

pub(super) fn guard(recipe: Recipe, options: &Options) -> Result<impl FnMut() -> Result<()>> {
    let (initial, running) = estimates(recipe, options);
    let check = move |need: u64| -> Result<()> {
        ensure!(has_room(need)?, LOW);
        Ok(())
    };
    check(initial)?;
    Ok(move || check(running))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn estimates_follow_the_recipe_and_the_batch_without_loading_models() {
        let image = estimates(Recipe::Image, &Recipe::Image.sample());
        let mut opt = Recipe::Video.sample();
        let small = estimates(Recipe::Video, &opt);
        opt.frames = 33;
        let large = estimates(Recipe::Video, &opt);
        assert!(image.0 < small.0 && small.0 < large.0 && small.1 < large.1);
        assert_eq!(image.0 - image.1, Recipe::Image.weights()[0].bytes);
        assert_eq!(small.0 - small.1, large.0 - large.1);
    }
}
