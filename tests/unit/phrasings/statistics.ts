import { isTold, type Row } from "./run";

const DATA = ["2, 4, 4, 7, 8"];
const statistics = (measure: string): Row["means"] => ({ do: "statistics", measure });
export const STATISTICS: Row[] = [
  {
    id: "mean", given: DATA, means: statistics("mean"), gives: "\\bar{x}=5",
    say: `find the mean
      what is the mean
      what's the average
      work out the average
      average of these
      mean please
      calculate the mean
      find the average of these numbers
      what do they average
      the mean of 2, 4, 4, 7, 8
      average 2, 4, 4, 7 and 8
      mean of 2, 4, 4, 7 and 8
      what's the average of 2 4 4 7 8
      find the arithmetic mean
      what is x bar
      get the average
      mean of the data
      can you find the average
      find the mean of 2, 4, 4, 7, 8
      avg of 2, 4, 4, 7, 8`,
  },
  {
    id: "median", given: DATA, means: statistics("median"), gives: "4",
    say: `find the median
      what is the median
      what's the middle value
      middle number
      which number is in the middle
      median please
      calculate the median
      median of 2, 4, 4, 7, 8
      find the median of 2, 4, 4, 7, 8
      work out the median
      the median of these numbers
      find the middle number
      median of the data
      give me the median
      what's the median of 2 4 4 7 8
      find the middle value of 2, 4, 4, 7, 8`,
  },
  {
    id: "mode", given: DATA, means: statistics("mode"), gives: "4",
    say: `find the mode
      what is the mode
      most common value
      which number comes up most
      what's the most common number
      which value appears most often
      mode of 2, 4, 4, 7, 8
      what is the modal value
      the most frequent value
      mode please
      calculate the mode
      work out the mode
      which one occurs the most
      find the most common number in 2, 4, 4, 7, 8
      mode of the data
      give me the mode`,
  },
  {
    id: "range of data", given: DATA, means: [statistics("range") as { do: "statistics" }, { do: "analyse", aspect: "range" }], gives: "6",
    say: `find the range
      what is the range
      range of 2, 4, 4, 7, 8
      find the range of 2, 4, 4, 7, 8
      work out the range
      range of the data
      calculate the range
      the range of these numbers
      how spread out are they from lowest to highest
      difference between the biggest and smallest
      biggest minus smallest
      range please
      what's the range of 2 4 4 7 8
      give me the range
      range of these values`,
  },
  {
    id: "variance", given: DATA, means: statistics("variance"), gives: "\\frac{24}{5}",
    say: `find the variance
      what is the variance
      variance of 2, 4, 4, 7, 8
      work out the variance
      calculate the variance
      variance please
      the variance of these numbers
      variance of the data
      find the variance of 2, 4, 4, 7, 8
      what's the variance of 2 4 4 7 8
      give me the variance
      find sigma squared
      get the variance
      find the population variance
      how much do they vary
      varience of the data`,
  },
  {
    id: "standard deviation", given: DATA, means: statistics("standard-deviation"), gives: "\\sqrt{30}",
    say: `find the standard deviation
      what is the standard deviation
      standard deviation of 2, 4, 4, 7, 8
      sd of 2, 4, 4, 7, 8
      how spread out are these
      work out the standard deviation
      calculate the sd
      std dev
      standard deviation please
      the standard deviation of these numbers
      find the sd
      standard dev of 2, 4, 4, 7, 8
      how spread out is the data
      find the st dev
      find sigma
      give me the standard deviation of the data
      standard deviaton`,
  },
  {
    id: "correlation", means: statistics("correlation"), gives: "0.96476", with: "1, 2, 3, 4 and 2, 4, 5, 9",
    say: `find the correlation between #
      correlation of #
      how correlated are #
      correlation coefficient of #
      pearson's correlation for #
      find the pmcc of #
      what is the correlation between #
      how strongly related are #
      product moment correlation coefficient for #
      find r for #
      calculate the correlation coefficient for #
      work out the correlation between #
      are # correlated
      correlation for #
      the correlation between #
      corelation between #`,
  },
  {
    id: "regression", means: statistics("regression"), gives: "y=\\frac{11}{5}x-\\frac{1}{2}", with: "1, 2, 3, 4 and 2, 4, 5, 9",
    say: `find the line of best fit for #
      regression line for #
      linear regression on #
      best fit line for #
      least squares line for #
      fit a line to #
      find the equation of the regression line for #
      line of best fit #
      what is the line of best fit for #
      do a linear regression on #
      find the regression line of y on x for #
      trend line for #
      work out the line of best fit for #
      which line fits # best
      fit a straight line to #
      find the best straight line through #`,
  },
  {
    id: "combinations", means: [{ do: "count", ways: "combinations" }, { do: "evaluate" }], gives: "120",
    say: `work out 10 choose 3
      how many ways can you choose 3 from 10
      how many ways can i pick 3 people from 10
      number of combinations of 3 from 10
      how many combinations of 3 from 10
      ways to choose 3 out of 10
      how many different groups of 3 can be made from 10
      how many teams of 3 from 10 people
      what is 10C3
      how many ways are there to select 3 from 10
      in how many ways can 3 be chosen from 10
      number of ways of choosing 3 from 10
      find 10 choose 3
      calculate 10C3
      how many ways to pick 3 out of 10
      choose 3 from 10`,
  },
  {
    id: "permutations", means: { do: "count", ways: "permutations" }, gives: "720",
    say: `how many ways can 3 of 10 be arranged
      permutations of 3 from 10
      10P3
      how many arrangements of 3 from 10
      number of ways to arrange 3 out of 10
      how many permutations of 3 from 10
      in how many ways can you arrange 3 of 10 books
      number of permutations of 3 from 10
      arrange 3 from 10
      how many ordered ways to pick 3 from 10
      ways to order 3 from 10
      how many ways can 3 people out of 10 be lined up
      find 10P3
      how many ways can 3 out of 10 be put in order
      how many ways can 3 of 10 people finish first second and third`,
  },
  {
    id: "binomial", means: { do: "probability", distribution: { kind: "binomial" } }, gives: isTold(/\\frac\{15\}\{128\}|0\.1171875/),
    say: `the probability of exactly 3 successes in 10 trials with probability 0.5
      probability of getting 3 heads in 10 coin tosses
      what's the chance of 3 heads in 10 flips
      chance of getting exactly 3 heads when i toss a coin 10 times
      P(X = 3) where X ~ B(10, 0.5)
      binomial with n = 10 and p = 0.5, find P(X = 3)
      how likely is it to get 3 heads from 10 coin flips
      if i flip a coin 10 times what is the probability of 3 heads
      probability of 3 tails in 10 tosses
      binomial probability of 3 successes in 10 trials with p = 0.5
      what is the probability of exactly 3 heads in 10 tosses of a fair coin
      probability of 3 successes out of 10 when the probability is 0.5
      i toss 10 coins, what's the probability of 3 heads
      find the chance of 3 successes in 10 attempts with a 50% chance each
      odds of 3 heads in 10 tosses
      probabilty of 3 heads in 10 tosses`,
  },
  {
    id: "expected value of a binomial", means: { do: "moment", of: "mean", distribution: { kind: "binomial" } }, gives: "=3",
    say: `find the expected value of B(10, 0.3)
      what is the expected value of B(10, 0.3)
      expected value of a binomial with 10 trials and probability 0.3
      what's the expected value of a binomial distribution with n = 10 and p = 0.3
      E(X) where X ~ B(10, 0.3)
      find E(X) for X ~ B(10, 0.3)
      if X ~ B(10, 0.3) find E(X)
      X ~ B(10, 0.3), what is the expected value
      mean of B(10, 0.3)
      find the mean of the binomial distribution B(10, 0.3)
      work out the expectation of B(10, 0.3)
      what is the mean of a binomial with 10 trials and probability 0.3
      calculate the expected value of X ~ B(10, 0.3)
      expected number of successes in 10 trials with probability 0.3
      how many successes would you expect in 10 trials with probability 0.3
      whats the average of a binomial with n = 10 and p = 0.3`,
  },
  {
    id: "expected value of listed values", means: { do: "moment", of: "mean", distribution: { kind: "listed" } }, gives: "=2.1",
    say: `find the expected value of 1, 2, 3 with probabilities 0.2, 0.5, 0.3
      what is the expected value of 1, 2 and 3 with probabilities 0.2, 0.5 and 0.3
      expected value of 1, 2, 3 with chances 0.2, 0.5, 0.3
      work out the expectation of 1, 2, 3 with probabilities 0.2, 0.5, 0.3
      the values 1, 2, 3 have probabilities 0.2, 0.5, 0.3, find the expected value
      X takes the values 1, 2, 3 with probabilities 0.2, 0.5, 0.3. Find E(X)
      find E(X) if X is 1, 2, 3 with probabilities 0.2, 0.5, 0.3
      calculate the expected value for 1, 2, 3 with probabilities 0.2, 0.5, 0.3
      mean of 1, 2, 3 with probabilities 0.2, 0.5, 0.3
      whats the expected value if 1, 2, 3 have probabilities 0.2, 0.5, 0.3
      the expected value when 1, 2, 3 have chances of 0.2, 0.5, 0.3
      can you find the expected value of 1, 2, 3 with probabilities 0.2, 0.5, 0.3
      expected value of the values 1, 2, 3 and probabilities 0.2, 0.5, 0.3
      given values 1, 2, 3 with probabilities 0.2, 0.5, 0.3 what is the expected value
      find the expected value of 1, 2, 3 having probabilities 20%, 50%, 30%`,
  },
  {
    id: "variance of a distribution", means: { do: "moment", of: "variance" }, gives: "=2.1",
    say: `find the variance of B(10, 0.3)
      what is the variance of B(10, 0.3)
      variance of a binomial with 10 trials and probability 0.3
      Var(X) where X ~ B(10, 0.3)
      find Var(X) if X ~ B(10, 0.3)
      if X ~ B(10, 0.3) find the variance
      X ~ B(10, 0.3), work out the variance
      calculate the variance of the binomial distribution B(10, 0.3)
      what's the variance of a binomial distribution with n = 10 and p = 0.3
      work out the variance of X ~ B(10, 0.3)
      the variance of a binomial with n = 10 and p = 0.3
      whats the variance for B(10, 0.3)
      can you find the variance of B(10, 0.3)
      given X ~ B(10, 0.3) what is Var(X)
      how do i get the variance of B(10, 0.3)`,
  },
  {
    id: "normal distribution", means: { do: "probability", distribution: { kind: "normal" } }, gives: "0.90879",
    say: `the probability that a normal variable with mean 100 and standard deviation 15 is less than 120
      normal distribution with mean 100 and sd 15, find P(X < 120)
      P(X < 120) where X ~ N(100, 15^2)
      if X is normally distributed with mean 100 and standard deviation 15, what is the probability X is below 120
      chance of being under 120 when the mean is 100 and the standard deviation is 15
      probability of less than 120 for a normal distribution with mean 100 and standard deviation 15
      normally distributed with mean 100 and standard deviation 15, what's the chance of less than 120
      how likely is a value below 120 if the mean is 100 and sd is 15 and it's normal
      normal with mean 100 sd 15, probability below 120
      for a normal distribution with mean 100 and standard deviation 15 find the probability of being less than 120
      IQ is normal with mean 100 and standard deviation 15, find the probability of an IQ under 120
      what proportion is below 120 in a normal distribution with mean 100 and sd 15
      find the probability that X is less than 120 when X is normal with mean 100 and sd 15
      X ~ N(100, 225), find P(X < 120)
      area under the normal curve below 120 with mean 100 and standard deviation 15`,
  },
  {
    id: "numbers on their own", means: { do: "data" }, gives: isTold(/Data: \$2,\\ 4,\\ 4,\\ 7,\\ 8\$/),
    say: `2, 4, 4, 7, 8
      2 4 4 7 8
      2, 4, 4, 7 and 8
      my numbers are 2, 4, 4, 7, 8
      the data is 2, 4, 4, 7, 8
      data: 2, 4, 4, 7, 8
      here are my numbers: 2, 4, 4, 7, 8
      the numbers 2, 4, 4, 7, 8
      data set 2, 4, 4, 7, 8
      use the data 2, 4, 4, 7, 8
      the values are 2, 4, 4, 7, 8
      i have the numbers 2, 4, 4, 7, 8
      scores: 2, 4, 4, 7, 8
      the scores were 2, 4, 4, 7, 8
      results: 2, 4, 4, 7, 8`,
  },
];
