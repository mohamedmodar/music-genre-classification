# Data

The dataset is not committed. To reproduce training and the feature-extraction check, get these files from
[GTZAN on Kaggle](https://www.kaggle.com/datasets/andradaolteanu/gtzan-dataset-music-genre-classification)
(free account required; each file can be downloaded on its own from the dataset's Data tab):

```
data/gtzan/
  features_3_sec.csv        # training table: 9,990 three-second slices, 58 features + label
  features_30_sec.csv       # optional: one row per 30 s track
  samples/                  # one WAV per genre, from genres_original/<genre>/<genre>.00000.wav
    blues.00000.wav
    classical.00000.wav
    ... (10 files)
```

The full `genres_original/` folder (about 1.2 GB) is only needed if feature extraction has to be
re-run over all 1,000 tracks.
